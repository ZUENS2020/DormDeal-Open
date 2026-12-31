import { PageContainer, ProTable, type ActionType, type ProColumns } from "@ant-design/pro-components";
import { App, Button, Descriptions, Drawer, Image, Space, Tag, Typography } from "antd";
import { useRef, useState } from "react";
import { Link } from "react-router-dom";

import {
  decideContent,
  fetchContent,
  fetchContentDetail,
  type ContentDetail,
  type ContentItem,
} from "../admin-api";
import { useAuth } from "../auth";
import { DecisionModal } from "./DecisionModal";
import { StatusTag } from "./StatusTag";

export function ContentModerationPage() {
  const { session } = useAuth();
  const { message } = App.useApp();
  const actionRef = useRef<ActionType>(null);
  const [pending, setPending] = useState<{ id: string; decision: string; title: string } | null>(null);
  const [detail, setDetail] = useState<ContentDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  async function openDetail(id: string) {
    setDetailLoading(true);
    try {
      setDetail(await fetchContentDetail(session, id));
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载详情失败");
    } finally {
      setDetailLoading(false);
    }
  }

  const columns: ProColumns<ContentItem>[] = [
    { title: "ID", dataIndex: "id", copyable: true, width: 160, hideInSearch: true },
    { title: "类型", dataIndex: "kind", width: 80, valueType: "select", valueEnum: { listing: "商品", wanted: "求购" } },
    { title: "标题", dataIndex: "title", ellipsis: true },
    { title: "价格", dataIndex: "price", width: 80, hideInSearch: true },
    {
      title: "状态",
      dataIndex: "status",
      width: 140,
      valueType: "select",
      valueEnum: { pending: "待审", all: "全部", moderation_pending: "审核中", active: "在售", needs_edit: "待改", blocked: "已下架" },
      render: (_, row) => <StatusTag value={row.status} />,
    },
    {
      title: "最新 AI",
      dataIndex: "lastModerationResult",
      width: 110,
      hideInSearch: true,
      render: (_, row) => (row.lastModerationResult ? <StatusTag value={row.lastModerationResult} /> : "-"),
    },
    { title: "反馈", dataIndex: "feedback", width: 120, hideInSearch: true, render: (_, row) => row.feedback ? <StatusTag value={row.feedback} /> : "-" },
    {
      title: "发布者",
      dataIndex: "ownerId",
      ellipsis: true,
      width: 140,
      render: (_, row) => <Link to={`/users/${encodeURIComponent(row.ownerId)}`}>{row.ownerId}</Link>,
    },
    { title: "时间", dataIndex: "createdAt", valueType: "dateTime", width: 180, hideInSearch: true },
    {
      title: "操作",
      valueType: "option",
      width: 280,
      hideInSearch: true,
      render: (_, row) => (
        <Space>
          <Button type="link" onClick={() => void openDetail(row.id)}>
            详情
          </Button>
          <Button type="link" onClick={() => setPending({ id: row.id, decision: "pass", title: "通过" })}>
            通过
          </Button>
          <Button type="link" onClick={() => setPending({ id: row.id, decision: "needs_edit", title: "退回修改" })}>
            退回
          </Button>
          <Button type="link" danger onClick={() => setPending({ id: row.id, decision: "reject", title: "驳回下架" })}>
            驳回
          </Button>
          <Link to={row.kind === "wanted" ? `/chats?wantedId=${encodeURIComponent(row.id)}` : `/chats?listingId=${encodeURIComponent(row.id)}`}>
            聊天
          </Link>
        </Space>
      ),
    },
  ];

  return (
    <PageContainer header={{ title: "内容审核" }}>
      <ProTable<ContentItem>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        search={{ labelWidth: "auto" }}
        pagination={{ pageSize: 20 }}
        request={async (params) => {
          const data = await fetchContent(session, {
            status: typeof params.status === "string" && params.status ? params.status : "pending",
            targetType: typeof params.kind === "string" ? params.kind : undefined,
            q: typeof params.title === "string" ? params.title : undefined,
            ownerId: typeof params.ownerId === "string" ? params.ownerId : undefined,
            limit: 50,
          });
          return { data: data.items, success: true };
        }}
      />
      <Drawer
        title={detail ? `审核详情 · ${detail.id}` : "审核详情"}
        open={Boolean(detail) || detailLoading}
        width={560}
        onClose={() => setDetail(null)}
        destroyOnClose
      >
        {detail ? (
          <Space direction="vertical" size="large" style={{ width: "100%" }}>
            <Descriptions column={1} size="small">
              <Descriptions.Item label="标题">{detail.title}</Descriptions.Item>
              <Descriptions.Item label="状态"><StatusTag value={detail.status} /></Descriptions.Item>
              <Descriptions.Item label="发布者">
                <Link to={`/users/${encodeURIComponent(detail.ownerId)}`}>{detail.ownerId}</Link>
              </Descriptions.Item>
              <Descriptions.Item label="详情">{detail.description || "（空）"}</Descriptions.Item>
              <Descriptions.Item label="反馈说明">{detail.feedbackMessage || "-"}</Descriptions.Item>
            </Descriptions>
            {detail.pendingAppeal ? (
              <div style={{ padding: 12, background: "#fff7e6", borderRadius: 8 }}>
                <Typography.Title level={5} style={{ marginTop: 0 }}>用户申诉（待处理）</Typography.Title>
                <Descriptions column={1} size="small">
                  <Descriptions.Item label="原因">{detail.pendingAppeal.reason}</Descriptions.Item>
                  <Descriptions.Item label="说明">{detail.pendingAppeal.detail || "-"}</Descriptions.Item>
                  <Descriptions.Item label="提交时间">{detail.pendingAppeal.createdAt}</Descriptions.Item>
                </Descriptions>
              </div>
            ) : null}
            {detail.mediaUrls.length ? (
              <Image.PreviewGroup>
                <Space wrap>
                  {detail.mediaUrls.map((url) => (
                    <Image key={url} src={url} width={96} height={96} style={{ objectFit: "cover" }} />
                  ))}
                </Space>
              </Image.PreviewGroup>
            ) : null}
            <div>
              <Typography.Title level={5}>审核结论历史</Typography.Title>
              {detail.history.length === 0 ? (
                <Typography.Text type="secondary">暂无 AI / 人工记录</Typography.Text>
              ) : (
                detail.history.map((item) => (
                  <div key={item.id} style={{ marginBottom: 12, paddingBottom: 12, borderBottom: "1px solid #f0f0f0" }}>
                    <Space wrap>
                      <StatusTag value={item.result} />
                      <Tag>{item.provider}</Tag>
                      {item.severity ? <Tag>severity {item.severity}</Tag> : null}
                      {item.confidence != null ? <Tag>conf {item.confidence}</Tag> : null}
                    </Space>
                    <div style={{ marginTop: 4 }}>
                      <Typography.Text type="secondary">{item.createdAt}</Typography.Text>
                    </div>
                    {item.message ? <div>{item.message}</div> : null}
                    {item.labels.length ? <div>labels: {item.labels.join(", ")}</div> : null}
                  </div>
                ))
              )}
            </div>
            <Space>
              <Button type="primary" onClick={() => setPending({ id: detail.id, decision: "pass", title: "通过" })}>
                通过
              </Button>
              <Button onClick={() => setPending({ id: detail.id, decision: "needs_edit", title: "退回修改" })}>
                退回
              </Button>
              <Button danger onClick={() => setPending({ id: detail.id, decision: "reject", title: "驳回下架" })}>
                驳回
              </Button>
            </Space>
          </Space>
        ) : (
          <Typography.Text type="secondary">加载中…</Typography.Text>
        )}
      </Drawer>
      <DecisionModal
        open={Boolean(pending)}
        title={pending ? `${pending.title} · ${pending.id}` : "审核"}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        onFinish={async (reason) => {
          if (!pending) return false;
          try {
            await decideContent(session, pending.id, pending.decision, reason);
            message.success("已提交决定");
            setPending(null);
            setDetail(null);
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
