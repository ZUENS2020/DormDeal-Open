import { Link, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { ProLayout } from "@ant-design/pro-components";
import {
  AuditOutlined,
  CloudServerOutlined,
  CommentOutlined,
  DashboardOutlined,
  FlagOutlined,
  BankOutlined,
  LogoutOutlined,
  SettingOutlined,
  ShopOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { Button, Spin } from "antd";

import { useAuth } from "../auth";

const ROUTES = {
  path: "/",
  routes: [
    { path: "/dashboard", name: "总览", icon: <DashboardOutlined /> },
    {
      path: "/moderation",
      name: "审核",
      icon: <AuditOutlined />,
      routes: [
        { path: "/moderation/content", name: "内容审核" },
        { path: "/moderation/identity", name: "身份申请" },
        { path: "/moderation/reports", name: "举报与争议", icon: <FlagOutlined /> },
      ],
    },
    { path: "/users", name: "用户", icon: <TeamOutlined /> },
    { path: "/listings", name: "商品 / 求购", icon: <ShopOutlined /> },
    { path: "/deal-cases", name: "交易争议", icon: <FlagOutlined /> },
    { path: "/chats", name: "聊天记录", icon: <CommentOutlined /> },
    { path: "/schools", name: "学校配置", icon: <BankOutlined /> },
    { path: "/operations/jobs", name: "任务", icon: <CloudServerOutlined /> },
    { path: "/settings", name: "设置", icon: <SettingOutlined /> },
  ],
};

export function AdminLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { loading, session, signOut } = useAuth();

  if (loading) {
    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Spin />
      </div>
    );
  }
  if (!session) {
    return <Navigate to="/login" replace />;
  }

  const title = session.user?.username || session.user?.email || session.user?.uid || "运营账号";

  return (
    <ProLayout
      title="DormDeal"
      layout="mix"
      fixSiderbar
      location={location}
      route={ROUTES}
      token={{
        header: { colorBgHeader: "#fff" },
      }}
      menuItemRender={(item, defaultDom) => {
        if (item.disabled || !item.path) {
          return <span style={{ cursor: "not-allowed", opacity: 0.45 }}>{defaultDom}</span>;
        }
        return <Link to={item.path}>{defaultDom}</Link>;
      }}
      onMenuHeaderClick={() => navigate("/dashboard")}
      avatarProps={{
        title,
        size: "small",
      }}
      actionsRender={() => [
        <Button
          key="logout"
          type="text"
          icon={<LogoutOutlined />}
          onClick={() => {
            void signOut().then(() => navigate("/login", { replace: true }));
          }}
        >
          退出
        </Button>,
      ]}
    >
      <Outlet />
    </ProLayout>
  );
}
