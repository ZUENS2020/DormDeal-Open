import { PageContainer, ProTable, type ActionType, type ProColumns } from "@ant-design/pro-components";
import { App, Button, Space, Typography } from "antd";
import { useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { fetchUsers, revealCampusName, setUserStatus, type UserItem } from "../admin-api";
import { useAuth } from "../auth";
import { DecisionModal } from "./DecisionModal";
import { StatusTag } from "./StatusTag";

export function UsersPage() {
  const { session } = useAuth();
  const { message } = App.useApp();
  const actionRef = useRef<ActionType>(null);
  const [searchParams] = useSearchParams();
  const [pending, setPending] = useState<{ id: string; kind: "block" | "restore" | "name" } | null>(null);

  const columns: ProColumns<UserItem>[] = [
    {
      title: "用户 ID",
      dataIndex: "id",
      copyable: true,
      width: 180,
      render: (_, row) => <Link to={`/users/${encodeURIComponent(row.id)}`}>{row.id}</Link>,
    },
    {
      title: "关键词",
      dataIndex: "q",
      hideInTable: true,
      fieldProps: { placeholder: "用户 ID / 昵称" },
      initialValue: searchParams.get("q") || undefined,
    },
    { title: "昵称", dataIndex: "nickname", ellipsis: true, hideInSearch: true },
    {
      title: "账号",
      dataIndex: "status",
      width: 100,
      valueType: "select",
      valueEnum: { active: "正常", blocked: "已限制" },
      render: (_, row) => <StatusTag value={row.status} />,
    },
    {
      title: "校园身份",
      dataIndex: "campusStatus",
      width: 120,
      valueType: "select",
      valueEnum: { unverified: "未认证", pending: "审核中", verified: "已认证", rejected: "已驳回", expired: "已过期" },
      render: (_, row) => <StatusTag value={row.campusStatus} />,
    },
    { title: "注册时间", dataIndex: "createdAt", valueType: "dateTime", width: 180, hideInSearch: true },
    {
      title: "操作",
      valueType: "option",
      width: 300,
      hideInSearch: true,
      render: (_, row) => (
        <Space>
          <Link to={`/users/${encodeURIComponent(row.id)}`}>档案</Link>
          {row.status === "blocked" ? (
            <Button type="link" onClick={() => setPending({ id: row.id, kind: "restore" })}>
              恢复
            </Button>
          ) : (
            <Button type="link" danger onClick={() => setPending({ id: row.id, kind: "block" })}>
              限制
            </Button>
          )}
          <Button type="link" onClick={() => setPending({ id: row.id, kind: "name" })}>
            查看姓名
          </Button>
          <Link to={`/chats?userId=${encodeURIComponent(row.id)}`}>聊天</Link>
        </Space>
      ),
    },
  ];

  return (
    <PageContainer header={{ title: "用户" }}>
      <Typography.Paragraph type="secondary">限制账号会阻止发布与交易；查看法定姓名会写审计日志。</Typography.Paragraph>
      <ProTable<UserItem>
        rowKey="id"
        actionRef={actionRef}
        columns={columns}
        search={{ labelWidth: "auto" }}
        pagination={{ pageSize: 20 }}
        request={async (params) => {
          const data = await fetchUsers(session, {
            q: typeof params.q === "string" ? params.q : undefined,
            status: typeof params.status === "string" ? params.status : undefined,
            campusStatus: typeof params.campusStatus === "string" ? params.campusStatus : undefined,
            limit: 50,
          });
          return { data: data.items, success: true };
        }}
      />
      <DecisionModal
        open={Boolean(pending)}
        title={
          pending?.kind === "name" ? `查看校园姓名 · ${pending.id}` : pending?.kind === "block" ? `限制用户 · ${pending.id}` : `恢复用户 · ${pending?.id}`
        }
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        onFinish={async (reason) => {
          if (!pending) return false;
          try {
            if (pending.kind === "name") {
              const name = await revealCampusName(session, pending.id, reason);
              message.success(name ? `法定姓名：${name}` : "没有可解密的校园姓名");
            } else {
              await setUserStatus(session, pending.id, pending.kind === "block" ? "blocked" : "active", reason);
              message.success("已更新用户状态");
              await actionRef.current?.reload();
            }
            setPending(null);
            return true;
          } catch (error) {
            message.error(error instanceof Error ? error.message : "操作失败");
            return false;
          }
        }}
      />
    </PageContainer>
  );
}
