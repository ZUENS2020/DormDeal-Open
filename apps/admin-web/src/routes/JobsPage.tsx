import { PageContainer, ProTable, type ActionType, type ProColumns } from "@ant-design/pro-components";
import { App, Button } from "antd";
import { useRef, useState } from "react";

import { fetchJobs, retryJob, type JobItem } from "../admin-api";
import { useAuth } from "../auth";
import { DecisionModal } from "./DecisionModal";
import { StatusTag } from "./StatusTag";

export function JobsPage() {
  const { session } = useAuth();
  const { message } = App.useApp();
  const actionRef = useRef<ActionType>(null);
  const [pending, setPending] = useState<string | null>(null);

  const columns: ProColumns<JobItem>[] = [
    { title: "任务 ID", dataIndex: "id", copyable: true, width: 180 },
    { title: "来源", dataIndex: "kind", width: 90, valueEnum: { outbox: "Outbox", ai_job: "AI" } },
    { title: "类型", dataIndex: "type", ellipsis: true },
    { title: "状态", dataIndex: "status", width: 120, render: (_, row) => <StatusTag value={row.status} /> },
    { title: "次数", dataIndex: "attempt", width: 70 },
    { title: "对象", dataIndex: "aggregateId", ellipsis: true },
    { title: "时间", dataIndex: "createdAt", valueType: "dateTime", width: 180 },
    {
      title: "操作",
      valueType: "option",
      width: 100,
      render: (_, row) =>
        row.status === "dead_letter" || row.status === "failed" ? (
          <Button type="link" onClick={() => setPending(row.id)}>
            重试
          </Button>
        ) : null,
    },
  ];

  return (
    <PageContainer header={{ title: "任务" }}>
      <ProTable<JobItem>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        search={false}
        pagination={{ pageSize: 20 }}
        request={async () => {
          const data = await fetchJobs(session, { limit: 50 });
          return { data: data.items, success: true };
        }}
      />
      <DecisionModal
        open={Boolean(pending)}
        title={pending ? `重试任务 · ${pending}` : "重试"}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        onFinish={async (reason) => {
          if (!pending) return false;
          try {
            await retryJob(session, pending, reason);
            message.success("已重新入队");
            setPending(null);
            await actionRef.current?.reload();
            return true;
          } catch (error) {
            message.error(error instanceof Error ? error.message : "重试失败");
            return false;
          }
        }}
      />
    </PageContainer>
  );
}
