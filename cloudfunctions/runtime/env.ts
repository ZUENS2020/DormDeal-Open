const ENV_ID_PATTERN = /^[a-zA-Z0-9-]{3,64}$/;

export function requireCloudBaseEnvId(env: NodeJS.ProcessEnv = process.env): string {
  const envId = env.CLOUDBASE_ENV_ID?.trim();
  if (!envId || !ENV_ID_PATTERN.test(envId)) {
    throw new Error("cloudbase_env_id_missing_or_invalid");
  }
  return envId;
}

export function cloudBaseAuthBase(env: NodeJS.ProcessEnv = process.env): string {
  return `https://${requireCloudBaseEnvId(env)}.api.tcloudbasegateway.com`;
}

export function campusEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.ENFORCE_CAMPUS?.trim().toLowerCase();
  return raw !== "0" && raw !== "false" && raw !== "off";
}

export type CampusIdsEnv = {
  h5PublicUrl: string;
  stateSecret: string;
  campusIdSecret: string;
  service: string;
  loginUrl: string;
  validateUrl: string;
  logoutUrl: string;
  nameAttr: string;
  identityAttr: string;
  legalNameKey: string;
  openScheme: string;
  allowMock: boolean;
};

export function campusIdsEnv(env: NodeJS.ProcessEnv = process.env): CampusIdsEnv {
  return {
    h5PublicUrl: env.CAMPUS_IDS_H5_BASE_URL?.trim() || "",
    stateSecret: env.IDS_CAS_STATE_SECRET?.trim() || "",
    campusIdSecret: env.CAMPUS_ID_HMAC_SECRET?.trim() || "",
    service: env.IDS_CAS_SERVICE?.trim() || "",
    loginUrl: env.IDS_CAS_LOGIN_URL?.trim() || "",
    validateUrl: env.IDS_CAS_VALIDATE_URL?.trim() || "",
    logoutUrl: env.IDS_CAS_LOGOUT_URL?.trim() || "",
    nameAttr: env.IDS_CAS_NAME_ATTR?.trim() || "",
    identityAttr: env.IDS_CAS_IDENTITY_ATTR?.trim() || "",
    legalNameKey: env.LEGAL_NAME_ENCRYPT_KEY?.trim() || "",
    openScheme: env.MINIAPP_OPEN_SCHEME?.trim() || "",
    allowMock: env.IDS_CAS_ALLOW_MOCK?.trim() === "1",
  };
}
