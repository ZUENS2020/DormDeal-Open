import cloudbase from "@cloudbase/js-sdk";

const ENV_ID = import.meta.env.VITE_CLOUDBASE_ENV_ID?.trim() || "dormdeal-example-env";
const REGION = import.meta.env.VITE_CLOUDBASE_REGION?.trim() || "ap-shanghai";
const ACCESS_KEY = import.meta.env.VITE_PUBLISHABLE_KEY?.trim() || "";

export const CLOUDBASE_ENV_ID = ENV_ID;

export function cloudbaseReady(): boolean {
  return ACCESS_KEY.length > 0;
}

export const app = cloudbase.init({
  env: ENV_ID,
  region: REGION,
  ...(ACCESS_KEY ? { accessKey: ACCESS_KEY } : {}),
  auth: { detectSessionInUrl: true },
});

export const auth = app.auth;
