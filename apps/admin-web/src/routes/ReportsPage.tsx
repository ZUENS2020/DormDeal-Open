import { PageContainer, ProTable, type ActionType, type ProColumns } from "@ant-design/pro-components";
import { App, Button, Space } from "antd";
import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { decideReport, fetchReports, type ReportItem } from "../admin-api";
import { useAuth } from "../auth";
import { DecisionModal } from "./DecisionModal";
import { StatusTag } from "./StatusTag";

export function ReportsPage() {
  const { session } = useAuth();
  const { message } = App.useApp();
  const actionRef = useRef<ActionType>(null);
  const [searchParams] = useSearchParams();
  const [pending, setPending] = useState<{ id: string; decision: string; title: string } | null>(null);

  const columns: ProColumns<ReportItem>[] = [
    { title: "举报 ID", dataIndex: "id", copyable: true, width: 160, hideInSearch: true },
    {
      title: "状态",
      dataIndex: "status",
      width: 120,
      valueType: "select",
      valueEnum: { pending: "待处理", all: "全部", resolved: "已办结", rejected: "已驳回", reviewing: "处理中" },
      initialValue: searchParams.get("status") || "pending",
      render: (_, row) => <StatusTag value={row.status} />,
    },
    {
      title: "对象类型",
      dataIndex: "targetType",
      width: 100,
      valueType: "select",
      valueEnum: { listing: "商品", wanted: "求购", user: "用户" },
      initialValue: searchParams.get("targetType") || undefined,
    },
    {
      title: "对象 ID",
      dataIndex: "targetId",
      copyable: true,
      ellipsis: true,
      initialValue: searchParams.get("targetId") || undefined,
      render: (_, row) =>
        row.targetType === "user" ? (
          <Link to={`/users/${encodeURIComponent(row.targetId)}`}>{row.targetId}</Link>
        ) : row.targetType === "listing" ? (
          <Link to={`/listings?q=${encodeURIComponent(row.targetId)}`}>{row.targetId}</Link>
        ) : (
          row.targetId
        ),
    },
    { title: "原因", dataIndex: "reason", ellipsis: true, hideInSearch: true },
    { title: "说明", dataIndex: "detail", ellipsis: true, hideInSearch: true },
    {
      title: "举报人",
      dataIndex: "reporterId",
      ellipsis: true,
      width: 140,
      initialValue: searchParams.get("reporterId") || undefined,
      render: (_, row) => <Link to={`/users/${encodeURIComponent(row.reporterId)}`}>{row.reporterId}</Link>,
    },
    {
      title: "关键词",
      dataIndex: "q",
      hideInTable: true,
      fieldProps: { placeholder: "ID / 原因 / 对象" },
    },
    { title: "时间", dataIndex: "createdAt", valueType: "dateTime", width: 180, hideInSearch: true },
    {
      title: "操作",
      valueType: "option",
      width: 160,
      hideInSearch: true,
      render: (_, row) => (
        <Space>
          <Button type="link" onClick={() => setPending({ id: row.id, decision: "resolve", title: "办结举报" })}>
            办结
          </Button>
          <Button type="link" danger onClick={() => setPending({ id: row.id, decision: "reject", title: "驳回举报" })}>
            驳回
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <PageContainer header={{ title: "举报与争议" }}>
      <ProTable<ReportItem>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        search={{ labelWidth: "auto" }}
        pagination={{ pageSize: 20 }}
        request={async (params) => {
          const data = await fetchReports(session, {
            status: typeof params.status === "string" && params.status ? params.status : "pending",
            targetType: typeof params.targetType === "string" ? params.targetType : undefined,
            targetId: typeof params.targetId === "string" ? params.targetId : undefined,
            reporterId: typeof params.reporterId === "string" ? params.reporterId : undefined,
            q: typeof params.q === "string" ? params.q : undefined,
            limit: 50,
          });
          return { data: data.items, success: true };
        }}
      />
      <DecisionModal
        open={Boolean(pending)}
        title={pending ? `${pending.title} · ${pending.id}` : "处理举报"}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        onFinish={async (reason) => {
          if (!pending) return false;
          try {
            await decideReport(session, pending.id, pending.decision, reason);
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
