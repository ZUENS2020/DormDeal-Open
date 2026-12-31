import { LoginForm, ProFormText } from "@ant-design/pro-components";
import { Typography } from "antd";
import { LockOutlined, UserOutlined } from "@ant-design/icons";
import { Navigate, useNavigate } from "react-router-dom";
import { useState } from "react";

import { fetchAdminMe } from "../admin-api";
import { useAuth, type AuthSession } from "../auth";
import { auth } from "../cloudbase";

function sessionFrom(value: unknown): AuthSession | null {
  if (!value || typeof value !== "object") return null;
  return value as AuthSession;
}

export function LoginPage() {
  const { ready, loading, session, signIn, signOut } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  if (!loading && session) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div
      style={{
        minHeight: "100vh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#f5f5f5",
      }}
    >
      <LoginForm
        title="DormDeal"
        subTitle="校园运营控制台"
        submitter={{
          searchConfig: { submitText: "登录" },
          submitButtonProps: { disabled: !ready || loading },
        }}
        onFinish={async (values) => {
          setError(null);
          const username = String(values.username ?? "").trim();
          const password = String(values.password ?? "");
          const signError = await signIn(username, password);
          if (signError) {
            setError(signError);
            return false;
          }
          const { data } = await auth.getSession();
          try {
            await fetchAdminMe(sessionFrom(data?.session));
          } catch (caught) {
            await signOut();
            setError(caught instanceof Error ? caught.message : "该账号不是运营账号");
            return false;
          }
          navigate("/dashboard", { replace: true });
          return true;
        }}
      >
        {!ready ? (
          <Typography.Paragraph type="danger">
            缺少 VITE_PUBLISHABLE_KEY，无法登录。把 CloudBase publishable key 写进 apps/admin-web/.env.local。
          </Typography.Paragraph>
        ) : null}
        {error ? <Typography.Paragraph type="danger">{error}</Typography.Paragraph> : null}
        <ProFormText
          name="username"
          fieldProps={{ prefix: <UserOutlined />, autoComplete: "username" }}
          placeholder="用户名"
          rules={[{ required: true, message: "请输入用户名" }]}
        />
        <ProFormText.Password
          name="password"
          fieldProps={{ prefix: <LockOutlined />, autoComplete: "current-password" }}
          placeholder="密码"
          rules={[{ required: true, message: "请输入密码" }]}
        />
      </LoginForm>
    </div>
  );
}
