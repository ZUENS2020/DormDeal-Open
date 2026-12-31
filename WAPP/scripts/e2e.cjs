const assert = require("node:assert/strict");
const esbuild = require("esbuild");
const fs = require("node:fs/promises");
const path = require("node:path");
const net = require("node:net");
const { execFileSync, spawn } = require("node:child_process");
const { trackProtocolErrors } = require("./e2e-connection.cjs");

const root = path.resolve(__dirname, "..");
const resultsRoot = path.join(root, "test-results");
const startedAt = new Date();
const runId =
  process.env.WECHAT_RELEASE_RUN_ID || `release-${startedAt.toISOString().replace(/[:.]/g, "-")}`;
const runResults = path.join(resultsRoot, runId);
const latestReport = path.join(resultsRoot, "e2e-report.json");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const checks = [];
const screenshots = [];
const exceptions = [];
const protocolErrors = [];
let app;
let cliProcess;
let cliPath;
let idePort;
let ownsDevTools = false;
let watchdog;
let project;
let automator;
const cleanupErrors = [];

function closeOwnedDevTools() {
  if (!ownsDevTools) return;
  if (process.platform === "win32" && cliProcess?.pid && cliProcess.exitCode === null) {
    try {
      execFileSync("taskkill.exe", ["/PID", String(cliProcess.pid), "/T", "/F"], {
        stdio: "ignore",
      });
    } catch {
      // The process tree may already be gone.
    }
  } else if (cliProcess && cliProcess.exitCode === null) {
    cliProcess.kill();
  }
  if (process.platform === "win32" && cliPath && project) {
    try {
      execFileSync(
        "powershell.exe",
        [
          "-NoProfile",
          "-File",
          path.join(__dirname, "close-automation.ps1"),
          "-CliPath",
          cliPath,
          "-ProjectPath",
          project,
          "-IdePort",
          String(idePort || 0),
        ],
        { stdio: "ignore" },
      );
    } catch {
      // The IDE may already be closed; cleanup must not hide the test result.
    }
  }
  if (process.platform === "darwin" && cliPath && project) {
    try {
      execFileSync(cliPath, ["close", "--project", project], { stdio: "ignore", timeout: 15_000 });
    } catch {
      cleanupErrors.push("macOS isolated DevTools project did not close");
    }
  }
  ownsDevTools = false;
}

function gitSha() {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], {
      cwd: path.resolve(root, ".."),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

async function until(check, label, timeout = 15_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await sleep(150);
  }
  throw new Error(`Timed out: ${label}`);
}

async function within(promise, label, timeout = 6_000) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out: ${label}`)), timeout);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function current(route) {
  await until(async () => (await app.currentPage())?.path === route, `route ${route}`);
  return app.currentPage();
}

async function screenshot(name) {
  const filename = `${name}.png`;
  await within(
    app.screenshot({ path: path.join(runResults, filename) }),
    `screenshot ${name}`,
    10_000,
  );
  screenshots.push(filename);
}

async function switchTab(route) {
  console.log(`[release:e2e] switch tab ${route}`);
  return within(app.switchTab(`/${route}`), `switch tab ${route}`, 10_000);
}

// Navigation can retire DevTools object handles before callMethod serializes
// its object result. Invoke the real page handler and return a primitive;
// observe the destination/data independently. Async failures still fail the run.
async function invokePage(page, method, ...args) {
  const found = await app.evaluate(
    function (route, name, values) {
      const pages = getCurrentPages();
      const current = pages[pages.length - 1];
      if (!current || current.route !== route || typeof current[name] !== "function") return false;
      const result = current[name].apply(current, values);
      if (result && typeof result.catch === "function")
        result.catch(function (error) {
          const data = getApp().globalData;
          if (!Array.isArray(data.releaseActionErrors)) data.releaseActionErrors = [];
          data.releaseActionErrors.push(String((error && error.message) || error));
        });
      return true;
    },
    page.path,
    method,
    args,
  );
  assert.equal(found, true, `Missing page handler ${page.path}.${method}`);
}

async function waitPageIdle(page, options = {}) {
  const { loadingKey = "loading", timeout = 20_000 } = options;
  await until(async () => (await page.data(loadingKey)) !== true, `${page.path} idle`, timeout);
}

async function writeReport(status, extra = {}) {
  const report = {
    schemaVersion: 1,
    status,
    runId,
    startedAt: startedAt.toISOString(),
    finishedAt: new Date().toISOString(),
    commit: gitSha(),
    platform: process.platform,
    node: process.version,
    sdk: require("@weapp-vite/miniprogram-automator/package.json").version,
    appId: process.env.WECHAT_TEST_APPID || "touristappid",
    stagingEnvId: "dormdeal-example-env",
    seedKind: process.env.WECHAT_RELEASE_SEED_KIND || "provided",
    project: project || null,
    checks,
    screenshots,
    exceptions,
    protocolErrors,
    cleanupErrors,
    limitations: [
      ...(process.env.WECHAT_RELEASE_SEED_KIND === "synthetic"
        ? ["广场种子为独立合成 Profile 创建的测试数据，不代表第二个真实微信账号"]
        : []),
      "微信开发者工具模拟器验证；真机、CloudBase 管理面和 Tencent IM 双账号另走 smoke matrix",
      "当前微信开发者工具使用 App-Service 降级通道；模拟器从启动首页验证，真机清缓存冷启动另行验收",
    ],
    ...extra,
  };
  const content = `${JSON.stringify(report, null, 2)}\n`;
  await fs.mkdir(runResults, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(runResults, "report.json"), content),
    fs.writeFile(latestReport, content),
  ]);
  return report;
}

async function collectTypeScriptFiles(directory) {
  const files = [];
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectTypeScriptFiles(target)));
    } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".d.ts")) {
      files.push(target);
    }
  }
  return files;
}

async function compileIsolatedProject() {
  const entryPoints = await collectTypeScriptFiles(project);
  assert(entryPoints.length > 0, "隔离工程没有 TypeScript 入口");
  await esbuild.build({
    entryPoints,
    outbase: project,
    outdir: project,
    bundle: false,
    platform: "browser",
    format: "cjs",
    target: "es2018",
    charset: "utf8",
    logLevel: "silent",
  });
  await fs.access(path.join(project, "pages", "home", "index.js"));
}

async function prepareProject() {
  await fs.mkdir(runResults, { recursive: true });
  if (process.env.WECHAT_REUSE_PROJECT) {
    project = path.resolve(process.env.WECHAT_REUSE_PROJECT);
    await fs.access(path.join(project, "pages", "home", "index.js"));
    return;
  }
  project = path.join(runResults, "project");
  await fs.mkdir(project, { recursive: true });
  for (const entry of [
    "app.ts",
    "app.json",
    "app.wxss",
    "package.json",
    "project.config.json",
    "sitemap.json",
    "tsconfig.json",
    "pages",
    "components",
    "custom-tab-bar",
    "services",
    "stores",
    "utils",
    "design",
    "features",
    "miniprogram_npm",
  ]) {
    await fs.cp(path.join(root, entry), path.join(project, entry), { recursive: true });
  }

  const toolConfig = JSON.parse(
    await fs.readFile(path.join(project, "project.config.json"), "utf8"),
  );
  toolConfig.projectname = `DormDeal-${runId}`;
  if (process.env.WECHAT_TEST_APPID) toolConfig.appid = process.env.WECHAT_TEST_APPID;
  await fs.writeFile(
    path.join(project, "project.config.json"),
    JSON.stringify(toolConfig, null, 2),
  );

  const appSource = await fs.readFile(path.join(project, "app.ts"), "utf8");
  assert(appSource.includes("App({"));
  await fs.writeFile(
    path.join(project, "app.ts"),
    appSource.replace("App({", `App({ globalData: { releaseRun: ${JSON.stringify(runId)} },`),
  );
  const homeSourcePath = path.join(project, "pages", "home", "index.ts");
  const homeSource = await fs.readFile(homeSourcePath, "utf8");
  assert(homeSource.includes("data: {"));
  await fs.writeFile(
    homeSourcePath,
    homeSource.replace("data: {", `data: { __releaseRun: ${JSON.stringify(runId)},`),
  );
  await compileIsolatedProject();
}

async function connectDevTools() {
  if (process.env.WECHAT_ATTACH_ENDPOINT) {
    app = trackProtocolErrors(
      await automator.connect({ wsEndpoint: process.env.WECHAT_ATTACH_ENDPOINT }),
      protocolErrors,
    );
    const attachedPage = await within(app.currentPage(), "attached startup page");
    const attachedRun = await within(attachedPage.data("__releaseRun"), "attached release marker");
    assert.equal(attachedRun, runId, "连接到了错误的自动化工程");
    return;
  }
  cliPath =
    process.env.WECHAT_CLI ||
    (process.platform === "win32"
      ? "D:/微信web开发者工具/cli.bat"
      : "/Applications/wechatwebdevtools.app/Contents/MacOS/cli");
  const port = process.env.WECHAT_AUTO_PORT
    ? Number(process.env.WECHAT_AUTO_PORT)
    : await new Promise((resolve, reject) => {
        const server = net.createServer();
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
          const address = server.address();
          server.close((error) => (error ? reject(error) : resolve(address.port)));
        });
      });

  if (process.platform === "win32") {
    ownsDevTools = true;
    cliProcess = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-File",
        path.join(__dirname, "enable-automation.ps1"),
        "-CliPath",
        cliPath,
        "-ProjectPath",
        project,
        "-AutomationPort",
        String(port),
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    cliProcess.stdout.on("data", (data) => {
      const output = String(data);
      const match = output.match(/listening on http:\/\/127\.0\.0\.1:(\d+)/);
      if (match) idePort = Number(match[1]);
      process.stdout.write(data);
    });
    cliProcess.stderr.on("data", (data) => process.stderr.write(data));
    let cliFailure;
    cliProcess.on("error", (error) => {
      cliFailure = error;
    });
    await until(
      async () => {
        if (cliFailure) throw cliFailure;
        try {
          const candidate = trackProtocolErrors(
            await within(
              automator.connect({ wsEndpoint: `ws://127.0.0.1:${port}` }),
              "automation connection",
            ),
            protocolErrors,
          );
          const candidatePage = await within(candidate.currentPage(), "miniapp startup page");
          const candidateRun = await within(
            candidatePage.data("__releaseRun"),
            "miniapp runtime readiness",
          );
          if (protocolErrors.length) {
            throw new Error(`DevTools protocol error: ${protocolErrors.at(-1)}`);
          }
          if (candidateRun !== runId) {
            candidate.disconnect();
            return false;
          }
          app = candidate;
          return true;
        } catch (error) {
          if (protocolErrors.length) throw error;
          return false;
        }
      },
      "connect to logged-in WeChat DevTools with Service Port enabled",
      90_000,
    );
    return;
  }

  ownsDevTools = !process.env.WECHAT_REUSE_PROJECT;
  app = trackProtocolErrors(
    await automator.launch({ cliPath, projectPath: project, port, trustProject: true }),
    protocolErrors,
  );
}

async function verifyLoggedInHome() {
  console.log("[release:e2e] inspect startup page");
  let page = await within(app.currentPage(), "read startup page", 10_000);
  if (page?.path !== "pages/home/index") {
    page = await switchTab("pages/home/index");
    page = await current("pages/home/index");
  }
  await until(
    async () =>
      (await page.data("__releaseRun")) === runId && Boolean((await page.data("icons"))?.me),
    "home view model",
  );
  await screenshot("01-home-shell");

  page = await switchTab("pages/me/index");
  page = await current("pages/me/index");
  await until(
    async () => (await page.data("sessionStatus")) === "ready",
    "authenticated session",
    25_000,
  );
  assert.match(String(await page.data("profileId")), /^usr_/);
  checks.push("登录后的 session.bootstrap 成功，Profile ID 已载入");

  page = await switchTab("pages/home/index");
  page = await current("pages/home/index");
  await until(async () => (await page.data("searching")) === false, "sell feed", 25_000);
  assert.equal(await page.data("feedError"), false, "出售广场加载失败");
  await screenshot("02-home-sell");
  checks.push("登录后首页与出售广场可加载");
  return page;
}

async function verifyListingDetail(home) {
  const feed = await home.data("feed");
  assert(
    Array.isArray(feed) && feed.length > 0,
    "staging 出售广场没有可用于 release gate 的种子 Listing",
  );
  const id = String(feed[0].id || "");
  assert(id, "出售广场第一条缺少 Listing ID");
  await invokePage(home, "onOpenCard", { detail: { id } });
  const page = await current("pages/listing-detail/index");
  await until(
    async () => Boolean(await page.data("title")) || (await page.data("missing")),
    "listing detail",
    20_000,
  );
  assert.equal(await page.data("missing"), false, "Listing 详情不可用");
  assert.equal(await page.data("listingId"), id);
  await screenshot("03-listing-detail");
  checks.push("从真实出售广场进入 Listing 详情");
  await app.navigateBack();
  return current("pages/home/index");
}

async function verifyWanted(home) {
  await invokePage(home, "onPlaza", { currentTarget: { dataset: { plaza: "want" } } });
  await until(
    async () => (await home.data("plaza")) === "want" && (await home.data("searching")) === false,
    "wanted feed",
    25_000,
  );
  assert.equal(await home.data("feedError"), false, "求购广场加载失败");
  await screenshot("04-home-wanted");
  const feed = await home.data("feed");
  assert(
    Array.isArray(feed) && feed.length > 0,
    "staging 求购广场没有可用于 release gate 的种子 WantedRequest",
  );
  const id = String(feed[0].id || "");
  assert(id, "求购广场第一条缺少 WantedRequest ID");
  await invokePage(home, "onOpenCard", { detail: { id } });
  const detail = await current("pages/listing-detail/index");
  await until(
    async () => Boolean(await detail.data("title")) || (await detail.data("missing")),
    "wanted detail",
    20_000,
  );
  assert.equal(await detail.data("missing"), false, "Wanted 详情不可用");
  assert.equal(await detail.data("wantedId"), id);
  await screenshot("05-wanted-detail");
  checks.push("真实 Wanted 广场与详情可加载");
  await app.navigateBack();
}

async function verifyPrivateLists() {
  for (const target of [
    { route: "pages/favorites/index", label: "收藏", screenshot: "06-favorites" },
    { route: "pages/history/index", label: "足迹", screenshot: "07-history" },
  ]) {
    const page = await app.navigateTo(`/${target.route}`);
    await current(target.route);
    await waitPageIdle(page);
    assert.equal(Boolean(await page.data("offline")), false, `${target.label}进入离线态`);
    assert.equal(String((await page.data("errorText")) || ""), "", `${target.label}加载失败`);
    await screenshot(target.screenshot);
    checks.push(`${target.label}列表可加载（允许空态）`);
    await app.navigateBack();
  }
}

async function verifyImEntry() {
  let page = await switchTab("pages/messages/index");
  page = await current("pages/messages/index");
  await waitPageIdle(page, { timeout: 25_000 });
  assert.equal(String((await page.data("errorText")) || ""), "", "IM 会话入口加载失败");
  await screenshot("08-messages");
  const threads = await page.data("threads");
  if (Array.isArray(threads) && threads.length > 0) {
    await invokePage(page, "onOpen", { currentTarget: { dataset: { id: threads[0].contextId } } });
    const chat = await current("pages/chat/index");
    await waitPageIdle(chat, { timeout: 25_000 });
    assert.equal(Boolean(await chat.data("missing")), false, "IM 首条会话不可用");
    assert.equal(String((await chat.data("errorText")) || ""), "", "IM 首条会话加载失败");
    await screenshot("09-chat");
    checks.push("IM 会话列表与首条聊天可进入");
    await app.navigateBack();
  } else {
    checks.push("IM 会话入口可加载（当前账号为空态）");
  }
}

async function verifyOfflineRecovery() {
  let page = await switchTab("pages/home/index");
  page = await current("pages/home/index");
  await app.mockWxMethod("getNetworkType", { networkType: "none" });
  await invokePage(page, "onRetry");
  await until(async () => (await page.data("pageState")) === "offline", "offline state");
  await screenshot("10-offline");
  await app.mockWxMethod("getNetworkType", { networkType: "wifi" });
  await invokePage(page, "onRetry");
  await until(async () => (await page.data("pageState")) !== "offline", "network recovery");
  await app.restoreWxMethod("getNetworkType");
  checks.push("离线态可见且网络恢复后退出离线态");
}

async function main() {
  assert.equal(
    Number(process.versions.node.split(".")[0]),
    22,
    `Release E2E requires Node.js 22; received ${process.version}`,
  );
  const { Launcher } = await import("@weapp-vite/miniprogram-automator");
  automator = new Launcher();
  watchdog = setTimeout(() => {
    console.error("Release E2E exceeded 180 seconds");
    closeOwnedDevTools();
    process.exit(1);
  }, 180_000);
  await prepareProject();
  console.log(`Release E2E project: ${project}`);
  if (process.argv.includes("--prepare-only")) {
    console.log(`Prepared JavaScript entry: ${path.join(project, "pages", "home", "index.js")}`);
    return;
  }
  await connectDevTools();
  console.log("[release:e2e] connected");
  app.on("exception", (event) => exceptions.push(String(event.message || event)));

  let home = await verifyLoggedInHome();
  console.log("[release:e2e] authenticated home passed");
  home = await verifyListingDetail(home);
  console.log("[release:e2e] listing detail passed");
  await verifyWanted(home);
  console.log("[release:e2e] wanted passed");
  await verifyPrivateLists();
  console.log("[release:e2e] private lists passed");
  await verifyImEntry();
  console.log("[release:e2e] IM entry passed");
  await verifyOfflineRecovery();
  console.log("[release:e2e] offline recovery passed");

  const actionErrors = await app.evaluate(function () {
    return JSON.stringify(getApp().globalData.releaseActionErrors || []);
  });
  assert.deepEqual(JSON.parse(actionErrors), [], "Unexpected asynchronous page action failure");
  assert.deepEqual(exceptions, [], "Unexpected miniapp runtime exceptions");
  assert.deepEqual(protocolErrors, [], "Unexpected DevTools protocol errors");
  app?.disconnect();
  closeOwnedDevTools();
  assert.deepEqual(cleanupErrors, [], "DevTools cleanup failed");
  const report = await writeReport("passed");
  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch(async (error) => {
    console.error(error.stack || error);
    app?.disconnect();
    closeOwnedDevTools();
    const report = await writeReport("failed", { error: String(error.message || error) });
    console.error(`Failure report: ${path.join(runResults, "report.json")}`);
    console.error(JSON.stringify(report, null, 2));
    process.exitCode = 1;
  })
  .finally(() => {
    clearTimeout(watchdog);
    app?.disconnect();
    closeOwnedDevTools();
  });

process.once("SIGINT", () => {
  closeOwnedDevTools();
  process.exit(130);
});

process.once("SIGTERM", () => {
  closeOwnedDevTools();
  process.exit(143);
});
