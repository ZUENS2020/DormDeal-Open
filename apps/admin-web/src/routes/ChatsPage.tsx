import {
  PageContainer,
  ProTable,
  type ActionType,
  type ProColumns,
} from "@ant-design/pro-components";
import { App, Button, Drawer, List, Space, Tag, Typography } from "antd";
import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import {
  fetchChatMessages,
  fetchChats,
  type ChatMessageItem,
  type ChatThreadItem,
} from "../admin-api";
import { useAuth } from "../auth";
import { StatusTag } from "./StatusTag";

export function ChatsPage() {
  const { session } = useAuth();
  const { message } = App.useApp();
  const actionRef = useRef<ActionType>(null);
  const [searchParams] = useSearchParams();
  const [open, setOpen] = useState<ChatThreadItem | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const listingId = searchParams.get("listingId") || undefined;
  const wantedId = searchParams.get("wantedId") || undefined;
  const userId = searchParams.get("userId") || undefined;

  async function openThread(row: ChatThreadItem) {
    setOpen(row);
    setLoadingMessages(true);
    try {
      const data = await fetchChatMessages(session, row.id);
      setMessages(data.items);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载聊天记录失败");
      setMessages([]);
    } finally {
      setLoadingMessages(false);
    }
  }

  const columns: ProColumns<ChatThreadItem>[] = [
    {
      title: "会话 ID",
      dataIndex: "id",
      copyable: true,
      ellipsis: true,
      width: 180,
      hideInSearch: true,
    },
    {
      title: "类型",
      dataIndex: "kind",
      width: 80,
      valueType: "select",
      valueEnum: { listing: "商品", wanted: "求购" },
      search: { transform: (value) => ({ targetType: value }) },
    },
    { title: "标题", dataIndex: "title", ellipsis: true, hideInSearch: true },
    {
      title: "关键词",
      dataIndex: "q",
      hideInTable: true,
      fieldProps: { placeholder: "标题 / 商品 ID / 用户 ID" },
    },
    {
      title: "商品 ID",
      dataIndex: "listingId",
      copyable: true,
      ellipsis: true,
      initialValue: listingId,
    },
    {
      title: "求购 ID",
      dataIndex: "wantedId",
      copyable: true,
      ellipsis: true,
      initialValue: wantedId,
    },
    { title: "买家", dataIndex: "buyerId", copyable: true, ellipsis: true, hideInSearch: true },
    { title: "卖家", dataIndex: "sellerId", copyable: true, ellipsis: true, hideInSearch: true },
    {
      title: "用户 ID",
      dataIndex: "userId",
      hideInTable: true,
      initialValue: userId,
      fieldProps: { placeholder: "买家或卖家 Profile ID" },
    },
    {
      title: "状态",
      dataIndex: "subjectStatus",
      width: 120,
      hideInSearch: true,
      render: (_, row) => <StatusTag value={row.subjectStatus} />,
    },
    {
      title: "锁定",
      dataIndex: "locked",
      width: 80,
      hideInSearch: true,
      render: (_, row) => (row.locked ? <Tag color="warning">已锁定</Tag> : <Tag>未锁定</Tag>),
    },
    {
      title: "更新时间",
      dataIndex: "createdAt",
      valueType: "dateTime",
      width: 180,
      hideInSearch: true,
    },
    {
      title: "操作",
      valueType: "option",
      width: 100,
      hideInSearch: true,
      render: (_, row) => (
        <Button type="link" onClick={() => void openThread(row)}>
          记录
        </Button>
      ),
    },
  ];

  return (
    <PageContainer header={{ title: "聊天记录" }}>
      <Typography.Paragraph type="secondary">
        可按历史商品、求购或用户检索会话。消息正文来自腾讯云 IM，早期副本仍会从数据库合并显示。
      </Typography.Paragraph>
      <ProTable<ChatThreadItem>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        search={{ labelWidth: "auto" }}
        pagination={{ pageSize: 20 }}
        request={async (params) => {
          const data = await fetchChats(session, {
            targetType: typeof params.kind === "string" ? params.kind : undefined,
            listingId:
              typeof params.listingId === "string" && params.listingId
                ? params.listingId
                : listingId,
            wantedId:
              typeof params.wantedId === "string" && params.wantedId ? params.wantedId : wantedId,
            userId: typeof params.userId === "string" && params.userId ? params.userId : userId,
            q: typeof params.q === "string" ? params.q : undefined,
            limit: 50,
          });
          return { data: data.items, success: true };
        }}
      />
      <Drawer
        title={open ? `${open.title} · ${open.id}` : "聊天记录"}
        width={520}
        open={Boolean(open)}
        onClose={() => {
          setOpen(null);
          setMessages([]);
        }}
      >
        {open ? (
          <Space direction="vertical" size={12} style={{ width: "100%" }}>
            <Typography.Text type="secondary">
              {open.kind === "wanted" ? "求购" : "商品"} {open.listingId || open.wantedId || "—"}
            </Typography.Text>
            <Typography.Text copyable={{ text: open.buyerId }}>买家 {open.buyerId}</Typography.Text>
            <Typography.Text copyable={{ text: open.sellerId }}>
              卖家 {open.sellerId}
            </Typography.Text>
            <List
              loading={loadingMessages}
              dataSource={messages}
              locale={{ emptyText: "没有聊天记录" }}
              renderItem={(item) => (
                <List.Item>
                  <List.Item.Meta
                    title={
                      <Space>
                        <Typography.Text copyable={{ text: item.senderId }}>
                          {item.senderId}
                        </Typography.Text>
                        <Tag>{item.source === "im" ? "IM" : "库"}</Tag>
                      </Space>
                    }
                    description={
                      <>
                        <div>{item.body}</div>
                        <Typography.Text type="secondary">{item.createdAt}</Typography.Text>
                      </>
                    }
                  />
                </List.Item>
              )}
            />
          </Space>
        ) : null}
      </Drawer>
    </PageContainer>
  );
}
