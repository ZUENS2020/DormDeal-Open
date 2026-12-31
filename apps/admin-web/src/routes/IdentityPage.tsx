import { PageContainer, ProTable, type ActionType, type ProColumns } from "@ant-design/pro-components";
import { App, Button, Space } from "antd";
import { useRef, useState } from "react";

import { decideIdentity, fetchIdentities, type IdentityItem } from "../admin-api";
import { useAuth } from "../auth";
import { DecisionModal } from "./DecisionModal";
import { StatusTag } from "./StatusTag";

export function IdentityPage() {
  const { session } = useAuth();
  const { message } = App.useApp();
  const actionRef = useRef<ActionType>(null);
  const [pending, setPending] = useState<{ id: string; decision: string; title: string } | null>(null);

  const columns: ProColumns<IdentityItem>[] = [
    { title: "申请 ID", dataIndex: "id", copyable: true, width: 160 },
    { title: "用户", dataIndex: "profileId", copyable: true },
    { title: "类型", dataIndex: "identityType", width: 100 },
    { title: "学校", dataIndex: "schoolId", width: 140 },
    { title: "状态", dataIndex: "status", width: 120, render: (_, row) => <StatusTag value={row.status} /> },
    { title: "时间", dataIndex: "createdAt", valueType: "dateTime", width: 180 },
    {
      title: "操作",
      valueType: "option",
      width: 160,
      render: (_, row) =>
        row.status === "pending" ? (
          <Space>
            <Button type="link" onClick={() => setPending({ id: row.id, decision: "approve", title: "通过身份" })}>
              通过
            </Button>
            <Button type="link" danger onClick={() => setPending({ id: row.id, decision: "reject", title: "驳回身份" })}>
              驳回
            </Button>
          </Space>
        ) : null,
    },
  ];

  return (
    <PageContainer header={{ title: "身份申请" }}>
      <ProTable<IdentityItem>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        search={false}
        pagination={{ pageSize: 20 }}
        request={async () => {
          const data = await fetchIdentities(session, { status: "pending", limit: 50 });
          return { data: data.items, success: true };
        }}
      />
      <DecisionModal
        open={Boolean(pending)}
        title={pending ? `${pending.title} · ${pending.id}` : "身份审核"}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        onFinish={async (reason) => {
          if (!pending) return false;
          try {
            await decideIdentity(session, pending.id, pending.decision, reason);
            message.success("已提交决定");
            setPending(null);
            await actionRef.current?.reload();
            return true;
          } catch (error) {
            message.error(error instanceof Error ? error.message : "提交失败");
            return false;
          }
        }}
      />
    </PageContainer>
  );
}
