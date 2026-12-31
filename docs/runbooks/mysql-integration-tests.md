# 真实 MySQL 集成测试

这套测试用于验证 DormDeal 在真实 MySQL 8.4 上的迁移、类型映射和并发语义。每次运行都会创建一个唯一的 `dormdeal_test_*` 数据库，依次应用 `cloudbase/mysql/*.sql`，结束后自动删除。它不会连接或清理 staging 数据。

## 本地运行

前置条件：Node.js 22、pnpm 9，以及正在运行的 Docker Desktop。

```bash
pnpm install
pnpm mysql:up
pnpm test:mysql
pnpm mysql:down
```

`mysql:down` 会删除本测试 Compose 项目的容器和数据卷。即使某个测试失败，Vitest 全局清理仍会尝试删除该次运行创建的临时数据库。

默认连接参数如下，只监听本机回环地址：

| 环境变量                  | 默认值          |
| ------------------------- | --------------- |
| `DORMDEAL_MYSQL_HOST`     | `127.0.0.1`     |
| `DORMDEAL_MYSQL_PORT`     | `33067`         |
| `DORMDEAL_MYSQL_USER`     | `root`          |
| `DORMDEAL_MYSQL_PASSWORD` | `dormdeal_test` |

测试会拒绝非回环主机，防止误连共享环境。只有受控 CI 才可显式设置 `DORMDEAL_MYSQL_ALLOW_REMOTE_TEST_HOST=1`。

## CI

GitHub Actions 的 `mysql-integration` job 使用 `mysql:8.4` service、Node 22 和测试专用凭据，然后运行 `pnpm test:mysql`。迁移失败会直接终止全局初始化，并在错误中显示出错的 SQL 文件名。

## 排错

- `ECONNREFUSED 127.0.0.1:33067`：启动 Docker Desktop，再运行 `pnpm mysql:up`。
- 容器不健康：运行 `docker compose -f tests/mysql/docker-compose.yml logs mysql` 查看启动日志。
- 端口占用：停止占用 `33067` 的程序，或同时修改 Compose 映射和 `DORMDEAL_MYSQL_PORT`。
- 迁移错误：从错误中的文件名开始检查；不要跳过失败迁移，也不要用 staging 库代替本地测试。
- 上次异常退出：先运行 `pnpm mysql:down`，再重新执行启动和测试命令。

## 新增回归测试

1. 在 `tests/mysql/` 新建 `*.test.ts`。
2. 使用 `inject("mysqlDatabase")` 取得本次隔离数据库名。
3. 使用 `createMysqlTestClient` 和 `createSqlExecutor` 访问真实 MySQL。
4. 使用 `support/fixtures.ts` 建最小外键数据图；新增通用 fixture 时保持唯一 ID。
5. 并发测试使用 `createRaceBarrier` 同步起跑，不使用固定 `sleep` 制造竞态。
6. 通过 `sqlAffected` 判断原子写入是否真正改变了行，不要用写后查询猜测当前请求是否获胜。
7. 用有界循环重复关键竞态，保证测试稳定且总时长可控。

MySQL 测试文件按顺序执行，并在单次运行专属的数据库中使用唯一 fixture ID。涉及全表领取的队列测试还会在用例前清理队列表，避免跨文件污染；不要自行开启文件并行。

当前覆盖：迁移约束、DECIMAL/JSON/DATETIME 映射、Deal CAS 与过期清理、IM `clientMessageId` 幂等、Favorite 写入原语、Favorite 仓库层幂等（DOR-44）、Outbox 领取/重试/死信。
