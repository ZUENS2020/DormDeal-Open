import { useEffect, useState } from "react";
import { PageContainer, ProCard } from "@ant-design/pro-components";
import { App, Spin, Typography } from "antd";
import { PILOT_SCHOOL_ID, type SchoolCatalogView } from "@dormdeal/contracts";

import { fetchAdminMe, fetchSchoolCatalog } from "../admin-api";
import { useAuth } from "../auth";

export function SchoolCatalogPage() {
  const { message } = App.useApp();
  const { session } = useAuth();
  const [catalog, setCatalog] = useState<SchoolCatalogView | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const me = await fetchAdminMe(session);
        const nextSchool = me.schoolId || PILOT_SCHOOL_ID;
        const next = await fetchSchoolCatalog(session, nextSchool);
        if (cancelled) return;
        setCatalog(next);
      } catch (error) {
        if (!cancelled) message.error(error instanceof Error ? error.message : "加载学校配置失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [message, session]);

  if (loading || !catalog) {
    return (
      <PageContainer header={{ title: "学校配置" }}>
        <div style={{ padding: 48, textAlign: "center" }}>
          <Spin />
        </div>
      </PageContainer>
    );
  }

  return (
    <PageContainer
      header={{
        title: catalog.schoolName,
        subTitle: "发布只区分南校区和北校区，不再维护楼宇、面交点或分类标签。",
      }}
    >
      <ProCard ghost gutter={12}>
        {catalog.campuses.map((campus) => (
          <ProCard key={campus.id} title={campus.name} bordered>
            <Typography.Text type="secondary">{campus.code}</Typography.Text>
          </ProCard>
        ))}
      </ProCard>
    </PageContainer>
  );
}
