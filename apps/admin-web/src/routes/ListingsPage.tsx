import { PageContainer, ProTable, type ActionType, type ProColumns } from "@ant-design/pro-components";
import { App, Button, Space } from "antd";
import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { decideContent, fetchListings, type ContentItem } from "../admin-api";
import { useAuth } from "../auth";
import { DecisionModal } from "./DecisionModal";
import { StatusTag } from "./StatusTag";

export function ListingsPage() {
  const { session } = useAuth();
  const { message } = App.useApp();
  const actionRef = useRef<ActionType>(null);
  const [searchParams] = useSearchParams();
  const [pending, setPending] = useState<{ id: string; decision: string; title: string } | null>(null);

  const columns: ProColumns<ContentItem>[] = [
    { title: "ID", dataIndex: "id", copyable: true, width: 160, hideInSearch: true },
    { title: "类型", dataIndex: "kind", width: 80, valueType: "select", valueEnum: { listing: "商品", wanted: "求购" } },
    { title: "标题", dataIndex: "title", ellipsis: true },
    { title: "价格", dataIndex: "price", width: 90, hideInSearch: true },
    {
      title: "状态",
      dataIndex: "status",
      width: 140,
      valueType: "select",
      valueEnum: { all: "全部", active: "在售/进行中", moderation_pending: "审核中", needs_edit: "待改", blocked: "已下架", sold: "已成交" },
      render: (_, row) => <StatusTag value={row.status} />,
    },
    { title: "学校", dataIndex: "schoolId", width: 140, hideInSearch: true },
    {
      title: "所有者",
      dataIndex: "ownerId",
      ellipsis: true,
      width: 140,
      initialValue: searchParams.get("ownerId") || undefined,
      render: (_, row) => <Link to={`/users/${encodeURIComponent(row.ownerId)}`}>{row.ownerId}</Link>,
    },
    { title: "时间", dataIndex: "createdAt", valueType: "dateTime", width: 180, hideInSearch: true },
    {
      title: "操作",
      valueType: "option",
      width: 210,
      hideInSearch: true,
      render: (_, row) => (
        <Space>
          {row.status === "blocked" || row.status === "needs_edit" ? (
            <Button type="link" onClick={() => setPending({ id: row.id, decision: "pass", title: "恢复上架" })}>
              恢复
            </Button>
          ) : (
            <Button type="link" danger onClick={() => setPending({ id: row.id, decision: "reject", title: "下架" })}>
              下架
            </Button>
          )}
          <Link to={row.kind === "wanted" ? `/chats?wantedId=${encodeURIComponent(row.id)}` : `/chats?listingId=${encodeURIComponent(row.id)}`}>
            聊天
          </Link>
        </Space>
      ),
    },
  ];

  return (
    <PageContainer header={{ title: "商品 / 求购" }}>
      <ProTable<ContentItem>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        search={{ labelWidth: "auto" }}
        pagination={{ pageSize: 20 }}
        request={async (params) => {
          const data = await fetchListings(session, {
            status: typeof params.status === "string" && params.status ? params.status : "all",
            targetType: typeof params.kind === "string" ? params.kind : undefined,
            q: typeof params.title === "string" ? params.title : undefined,
            ownerId: typeof params.ownerId === "string" ? params.ownerId : undefined,
            limit: 50,
          });
          return { data: data.items, success: true };
        }}
      />
      <DecisionModal
        open={Boolean(pending)}
        title={pending ? `${pending.title} · ${pending.id}` : "操作"}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        onFinish={async (reason) => {
          if (!pending) return false;
          try {
            await decideContent(session, pending.id, pending.decision, reason);
            message.success("已提交");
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
