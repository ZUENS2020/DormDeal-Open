declare module "wx-server-sdk" {
  export interface WxContext {
    OPENID?: string;
    APPID?: string;
    UNIONID?: string;
  }

  export interface CloudFileURLItem {
    fileID?: string;
    status?: number;
    tempFileURL?: string;
  }

  export interface Cloud {
    DYNAMIC_CURRENT_ENV: string;
    init(opts: { env: string }): void;
    callFunction(input: { name: string; data: Record<string, unknown> }): Promise<unknown>;
    getWXContext(): WxContext;
    openapi: {
      subscribeMessage: {
        send(input: {
          touser: string;
          templateId: string;
          page: string;
          data: Record<string, { value: string }>;
          miniprogramState: "developer" | "trial" | "formal";
        }): Promise<{ errCode?: number; errcode?: number }>;
      };
    };
    getTempFileURL(opts: { fileList: string[] }): Promise<{ fileList?: CloudFileURLItem[] }>;
    downloadFile(opts: { fileID: string }): Promise<{ fileContent?: Buffer }>;
    uploadFile(opts: { cloudPath: string; fileContent: Buffer }): Promise<{ fileID?: string }>;
  }

  const cloud: Cloud;
  export default cloud;
}

declare module "@cloudbase/node-sdk" {
  const tcb: {
    init(opts: { env: string }): {
      mysql(): unknown;
      database?: () => unknown;
      models?: {
        $runSQL?: (sql: string, params?: Record<string, unknown>) => Promise<unknown>;
        $runSQLRaw?: (sql: string) => Promise<unknown>;
      };
      ai(): {
        createModel(group: string): {
          generateText(input: {
            model: string;
            messages: Array<{ role: string; content: unknown }>;
          }): Promise<{ text?: string }>;
        };
      };
    };
  };
  export default tcb;
}
