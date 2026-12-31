import { PageContainer } from "@ant-design/pro-components";
import { App, Card, Col, Descriptions, Row, Spin, Statistic, Typography } from "antd";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";

import { fetchUser, type UserDossier } from "../admin-api";
import { useAuth } from "../auth";
import { StatusTag } from "./StatusTag";

export function UserDetailPage() {
  const { id = "" } = useParams();
  const { session } = useAuth();
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<UserDossier | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (!id) return;
      setLoading(true);
      try {
        const data = await fetchUser(session, id);
        if (!cancelled) setUser(data);
      } catch (error) {
        if (!cancelled) {
          setUser(null);
          message.error(error instanceof Error ? error.message : "加载用户失败");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [id, session, message]);

  return (
    <PageContainer
      header={{
        title: "用户档案",
        subTitle: id,
        onBack: () => history.back(),
      }}
    >
      {loading ? (
        <Spin />
      ) : !user ? (
        <Typography.Text type="secondary">未找到用户</Typography.Text>
      ) : (
        <SpaceBlocks user={user} />
      )}
    </PageContainer>
  );
}

function SpaceBlocks({ user }: { user: UserDossier }) {
  return (
    <>
      <Card style={{ marginBottom: 16 }}>
        <Descriptions column={2}>
          <Descriptions.Item label="用户 ID">{user.id}</Descriptions.Item>
          <Descriptions.Item label="昵称">{user.nickname || "-"}</Descriptions.Item>
          <Descriptions.Item label="账号"><StatusTag value={user.status} /></Descriptions.Item>
          <Descriptions.Item label="校园身份"><StatusTag value={user.campusStatus} /></Descriptions.Item>
          <Descriptions.Item label="注册时间">{user.createdAt}</Descriptions.Item>
        </Descriptions>
      </Card>
      <Row gutter={16} style={{ marginBottom: 16 }}>
        <Col span={4}><Card><Statistic title="商品" value={user.counts.listings} /></Card></Col>
        <Col span={4}><Card><Statistic title="求购" value={user.counts.wanted} /></Card></Col>
        <Col span={4}><Card><Statistic title="发起举报" value={user.counts.reportsFiled} /></Card></Col>
        <Col span={4}><Card><Statistic title="被举报" value={user.counts.reportsAgainst} /></Card></Col>
        <Col span={4}><Card><Statistic title="会话" value={user.counts.openChats} /></Card></Col>
      </Row>
      <Card title="快捷入口">
        <Typography.Paragraph>
          <Link to={`/listings?ownerId=${encodeURIComponent(user.id)}`}>查看商品 / 求购</Link>
        </Typography.Paragraph>
        <Typography.Paragraph>
          <Link to={`/chats?userId=${encodeURIComponent(user.id)}`}>查看聊天记录</Link>
        </Typography.Paragraph>
        <Typography.Paragraph>
          <Link to={`/moderation/reports?reporterId=${encodeURIComponent(user.id)}`}>作为举报人</Link>
          {" · "}
          <Link to={`/moderation/reports?targetId=${encodeURIComponent(user.id)}&targetType=user`}>被举报案件</Link>
        </Typography.Paragraph>
        <Typography.Paragraph>
          <Link to={`/settings?targetId=${encodeURIComponent(user.id)}&targetType=profile`}>相关审计（设置页）</Link>
        </Typography.Paragraph>
      </Card>
    </>
  );
}
