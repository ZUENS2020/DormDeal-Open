import {
  PageContainer,
  ProCard,
  ProForm,
  ProFormDigit,
  ProFormSelect,
  ProFormSwitch,
  ProFormText,
  ProFormTextArea,
  ProTable,
  type ActionType,
  type ProColumns,
} from "@ant-design/pro-components";
import { App, Space, Spin, Tag, Typography } from "antd";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  fetchAuditLogs,
  fetchSettings,
  saveSettings,
  type AppSettings,
  type AuditItem,
  type CapabilityStatus,
} from "../admin-api";
import { useAuth } from "../auth";
import { DecisionModal } from "./DecisionModal";

type SettingsForm = AppSettings;

function capabilityTag(ok: boolean, label: string) {
  return <Tag color={ok ? "success" : "default"}>{label}{ok ? "已接入" : "未配置"}</Tag>;
}

export function SettingsPage() {
  const { session } = useAuth();
  const { message } = App.useApp();
  const actionRef = useRef<ActionType>(null);
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [capabilities, setCapabilities] = useState<CapabilityStatus>({
    cloudbaseAi: false,
    campusIds: false,
    im: false,
    tokenhubEmbeddings: false,
  });
  const [pending, setPending] = useState<AppSettings | null>(null);

  async function reload() {
    const data = await fetchSettings(session);
    setSettings(data.settings);
    setCapabilities(data.capabilities);
  }

  useEffect(() => {
    void reload()
      .catch((error: unknown) => {
        message.error(error instanceof Error ? error.message : "加载设置失败");
      })
      .finally(() => setLoading(false));
  }, [message, session]);

  const columns: ProColumns<AuditItem>[] = [
    { title: "时间", dataIndex: "createdAt", valueType: "dateTime", width: 180, hideInSearch: true },
    {
      title: "操作者",
      dataIndex: "actorId",
      ellipsis: true,
      width: 160,
      initialValue: searchParams.get("actorId") || undefined,
    },
    { title: "动作", dataIndex: "action", width: 160, initialValue: searchParams.get("action") || undefined },
    {
      title: "对象类型",
      dataIndex: "targetType",
      width: 120,
      initialValue: searchParams.get("targetType") || undefined,
    },
    {
      title: "对象 ID",
      dataIndex: "targetId",
      ellipsis: true,
      initialValue: searchParams.get("targetId") || undefined,
    },
    { title: "原因", dataIndex: "reason", ellipsis: true, hideInSearch: true },
  ];

  if (loading || !settings) {
    return (
      <PageContainer header={{ title: "设置" }}>
        <div style={{ padding: 48, textAlign: "center" }}>
          <Spin />
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer header={{ title: "设置", subTitle: "运营策略、审核模型和限额都在这里改。密钥仍走云函数环境变量。" }}>
      <ProCard title="外部能力状态" style={{ marginBottom: 16 }}>
        <Space wrap>
          {capabilityTag(capabilities.cloudbaseAi, "CloudBase AI")}
          {capabilityTag(capabilities.tokenhubEmbeddings, "TokenHub Embedding")}
          {capabilityTag(capabilities.campusIds, "校园认证")}
          {capabilityTag(capabilities.im, "即时通讯")}
        </Space>
        <Typography.Paragraph type="secondary" style={{ marginTop: 12, marginBottom: 0 }}>
          密钥、CAS 地址和 HMAC 不在后台展示或写入。
        </Typography.Paragraph>
      </ProCard>

      <ProForm<SettingsForm>
        key={JSON.stringify(settings)}
        grid
        submitter={{ searchConfig: { submitText: "保存设置" } }}
        initialValues={settings}
        onFinish={async (values) => {
          setPending(values);
          return false;
        }}
      >
        <ProCard title="运营策略" style={{ marginBottom: 16 }} colSpan={24} ghost>
          <ProFormSwitch name={["policy", "enforceCampus"]} label="强制校园认证" extra="关闭后周末试用可以跳过校园认证闸门" />
          <ProFormSwitch name={["policy", "matchingEnabled"]} label="向量匹配" extra="关闭后新上架商品不再写入检索向量" />
          <ProFormSwitch name={["policy", "imEnabled"]} label="即时通讯" extra="关闭后小程序不再登录腾讯云 IM。密钥只放云函数环境变量 IM_SDK_APP_ID / IM_SECRET_KEY。" />
        </ProCard>
        <ProCard title="内容审核模型" style={{ marginBottom: 16 }} colSpan={24} ghost>
          <ProFormSwitch
            name={["ai", "moderationEnabled"]}
            label="自动审核开关（已废弃）"
            disabled
            extra="发布一律走 TokenHub 视觉模型；关闭也不会跳过模型。此开关仅保留兼容，勿依赖。"
          />
          <ProFormText
            name={["ai", "moderationModel"]}
            label="审核模型"
            colProps={{ span: 8 }}
            extra="TokenHub 模型 ID，例如 glm-5.3-flashx"
            rules={[{ required: true, pattern: /^[a-z0-9._-]{1,32}$/i, message: "模型 ID 只能含字母数字 . _ -" }]}
          />
          <ProFormText name={["ai", "moderationGroup"]} label="模型组" colProps={{ span: 8 }} extra="当前固定 tokenhub" />
          <ProFormDigit name={["ai", "moderationMaxImages"]} label="送审图片数" colProps={{ span: 8 }} min={1} max={8} />
          <ProFormTextArea
            name={["ai", "moderationPrompt"]}
            label="审核提示词"
            fieldProps={{ autoSize: { minRows: 6, maxRows: 12 }, maxLength: 4000, showCount: true }}
            rules={[{ required: true, min: 20, message: "提示词至少 20 字" }]}
          />
          <ProFormSwitch
            name={["ai", "extractEnabled"]}
            label="字段抽取"
            extra="默认开启：编辑器可请求 glm-5.3-flashx 提取商品字段；关闭后接口返回 ai_extract_disabled"
          />
          <ProFormText
            name={["ai", "extractModel"]}
            label="抽取模型"
            colProps={{ span: 8 }}
            extra="TokenHub 模型 ID，例如 glm-5.3-flashx"
            rules={[{ pattern: /^[a-z0-9._-]{1,32}$/i, message: "模型 ID 只能含字母数字 . _ -" }]}
          />
        </ProCard>
        <ProCard title="广场检索向量" style={{ marginBottom: 16 }} colSpan={24} ghost>
          <ProFormSwitch
            name={["ai", "embeddingEnabled"]}
            label="TokenHub Embedding"
            extra="关闭后广场搜索退回校园 hash。密钥走云函数 TOKENHUB_API_KEY，后台不展示。"
          />
          <ProFormText
            name={["ai", "embeddingModel"]}
            label="Embedding 模型"
            colProps={{ span: 12 }}
            extra="默认 kinfra-vl-embedding-8b；也可改为 kinfra-vl-embedding-2b 或 kinfra-text-embedding-0.6b"
            rules={[{ required: true, pattern: /^[a-z0-9._-]{1,32}$/i, message: "模型 ID 只能含字母数字 . _ -" }]}
          />
          <ProFormSelect
            name={["ai", "embeddingDimension"]}
            label="向量维度"
            colProps={{ span: 12 }}
            options={[256, 512, 768, 1024, 1536, 2048, 2560, 4096].map((value) => ({ value, label: String(value) }))}
            extra="8b 固定 4096 维，改模型后已写入的旧向量会按新模型重算"
          />
        </ProCard>
        <ProCard title="发布限额" colSpan={24} ghost>
          <ProFormDigit name={["limits", "maxListingMedia"]} label="商品图片上限" colProps={{ span: 6 }} min={1} max={12} />
          <ProFormDigit name={["limits", "maxWantedMedia"]} label="求购图片上限" colProps={{ span: 6 }} min={1} max={9} />
          <ProFormDigit name={["limits", "maxUploadMb"]} label="单图大小 MB" colProps={{ span: 6 }} min={1} max={20} />
          <ProFormDigit name={["limits", "draftTtlDays"]} label="草稿保留天数" colProps={{ span: 6 }} min={1} max={60} />
        </ProCard>
      </ProForm>

      <ProTable<AuditItem>
        headerTitle="审计日志"
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        search={{ labelWidth: "auto" }}
        pagination={{ pageSize: 20 }}
        request={async (params) => {
          const data = await fetchAuditLogs(session, {
            actorId: typeof params.actorId === "string" ? params.actorId : undefined,
            targetType: typeof params.targetType === "string" ? params.targetType : undefined,
            targetId: typeof params.targetId === "string" ? params.targetId : undefined,
            action: typeof params.action === "string" ? params.action : undefined,
            limit: 50,
          });
          return { data: data.items, success: true };
        }}
      />
      <DecisionModal
        open={Boolean(pending)}
        title="保存运营设置"
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        onFinish={async (reason) => {
          if (!pending) return false;
          try {
            const data = await saveSettings(session, { settings: pending, reason });
            setSettings(data.settings);
            setCapabilities(data.capabilities);
            message.success("设置已保存");
            setPending(null);
            await actionRef.current?.reload();
            return true;
          } catch (error) {
            message.error(error instanceof Error ? error.message : "保存失败");
            return false;
          }
        }}
      />
    </PageContainer>
  );
}
