import { PageContainer, ProCard } from "@ant-design/pro-components";
import { Col, Row, Statistic } from "antd";
import { useEffect, useState } from "react";

import { fetchDashboard, type DashboardStats } from "../admin-api";
import { useAuth } from "../auth";

const EMPTY: DashboardStats = {
  listingsActive: 0,
  listingsPending: 0,
  wantedActive: 0,
  reportsPending: 0,
  identitiesPending: 0,
  jobsQueued: 0,
  jobsDeadLetter: 0,
  usersBlocked: 0,
};

export function DashboardPage() {
  const { session } = useAuth();
  const [stats, setStats] = useState<DashboardStats>(EMPTY);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    void fetchDashboard(session)
      .then((data) => {
        if (!cancelled && data.stats) setStats(data.stats);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  return (
    <PageContainer header={{ title: "总览" }} loading={loading}>
      <Row gutter={[16, 16]}>
        <Col xs={24} sm={12} lg={6}>
          <ProCard>
            <Statistic title="在售商品" value={stats.listingsActive} />
          </ProCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ProCard>
            <Statistic title="内容待审" value={stats.listingsPending} />
          </ProCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ProCard>
            <Statistic title="进行中求购" value={stats.wantedActive} />
          </ProCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ProCard>
            <Statistic title="待处理举报" value={stats.reportsPending} />
          </ProCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ProCard>
            <Statistic title="身份申请" value={stats.identitiesPending} />
          </ProCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ProCard>
            <Statistic title="排队任务" value={stats.jobsQueued} />
          </ProCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ProCard>
            <Statistic title="死信 / 失败" value={stats.jobsDeadLetter} />
          </ProCard>
        </Col>
        <Col xs={24} sm={12} lg={6}>
          <ProCard>
            <Statistic title="受限用户" value={stats.usersBlocked} />
          </ProCard>
        </Col>
      </Row>
    </PageContainer>
  );
}
