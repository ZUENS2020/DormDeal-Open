import { PILOT_SCHOOL_ID } from "@dormdeal/contracts";
import {
  createHttpCasAdapter,
  createMockCasAdapter,
  handleCampusIdsHttp,
  isCampusIdsPath,
  requestPath,
} from "@dormdeal/domain";
import { encryptUtf8Aes256Gcm, parseAes256GcmKey } from "@dormdeal/shared";

import { createMysqlCampusIdsStore } from "../../runtime/campus-ids.js";
import { campusIdsEnv } from "../../runtime/env.js";

type HttpEvent = {
  httpMethod?: string;
  method?: string;
  path?: string;
  pathName?: string;
  queryString?: string;
  queryStringParameters?: Record<string, string | undefined>;
  headers?: Record<string, string | undefined>;
};

export async function main(event: HttpEvent = {}): Promise<{
  statusCode: number;
  headers: Record<string, string>;
  body: string;
}> {
  const path = requestPath(event);
  if (isCampusIdsPath(path)) {
    const env = campusIdsEnv();
    const encryptLegalName = (name: string) => {
      if (!env.legalNameKey) throw new Error("legal_name_key_missing");
      return encryptUtf8Aes256Gcm(parseAes256GcmKey(env.legalNameKey), name);
    };
    try {
      return await handleCampusIdsHttp(event, {
        now: () => Date.now(),
        store: createMysqlCampusIdsStore(),
        cas: env.validateUrl
          ? createHttpCasAdapter({
              validateUrl: env.validateUrl,
              nameAttr: env.nameAttr || undefined,
              identityAttr: env.identityAttr || undefined,
            })
          : env.allowMock
            ? createMockCasAdapter()
            : undefined,
        service: env.service,
        schoolId: PILOT_SCHOOL_ID,
        stateSecret: env.stateSecret,
        campusIdSecret: env.campusIdSecret,
        encryptLegalName,
        allowMock: env.allowMock || !env.validateUrl,
        loginUrl: env.loginUrl || undefined,
        logoutUrl: env.logoutUrl || undefined,
        openScheme: env.openScheme || undefined,
      });
    } catch {
      return {
        statusCode: 500,
        headers: { "Content-Type": "text/html; charset=utf-8" },
        body: "<!doctype html><p>校园认证暂时不可用</p>",
      };
    }
  }

  return {
    statusCode: 200,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({ ok: true, service: "webhook-ingress" }),
  };
}
