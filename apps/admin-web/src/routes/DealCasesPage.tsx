import { useRef, useState } from "react";
import {
  PageContainer,
  ProTable,
  type ActionType,
  type ProColumns,
} from "@ant-design/pro-components";
import { App, Button, Space } from "antd";
import { useAuth } from "../auth";
import { fetchDealCases, resolveDealCase, type DealCaseItem } from "../admin-api";
import { DecisionModal } from "./DecisionModal";

export function DealCasesPage() {
  const { session } = useAuth();
  const { message } = App.useApp();
  const actionRef = useRef<ActionType>(null);
  const [pending, setPending] = useState<{
    row: DealCaseItem;
    decision: "cancel" | "complete";
  } | null>(null);
  const columns: ProColumns<DealCaseItem>[] = [
    { title: "交易 ID", dataIndex: "dealId", copyable: true, width: 210 },
    { title: "供给", dataIndex: "title" },
    { title: "买方", dataIndex: "buyerId", ellipsis: true },
    { title: "卖方", dataIndex: "sellerId", ellipsis: true },
    { title: "约定价", dataIndex: "agreedPrice" },
    { title: "更新时间", dataIndex: "updatedAt", valueType: "dateTime" },
    {
      title: "处理",
      valueType: "option",
      render: (_, row) => (
        <Space>
          <Button type="link" onClick={() => setPending({ row, decision: "cancel" })}>
            取消并释放
          </Button>
          <Button type="link" onClick={() => setPending({ row, decision: "complete" })}>
            确认已完成
          </Button>
        </Space>
      ),
    },
  ];
  return (
    <PageContainer
      header={{
        title: "交易争议",
        subTitle: "争议期间冻结自动推进。处理前核实双方记录，填写原因并留存审计。平台不处理付款。",
      }}
    >
      <ProTable<DealCaseItem>
        rowKey="dealId"
        search={false}
        actionRef={actionRef}
        columns={columns}
        pagination={{ pageSize: 20 }}
        request={async () => ({ data: (await fetchDealCases(session)).items, success: true })}
      />
      <DecisionModal
        open={Boolean(pending)}
        title={pending?.decision === "cancel" ? "取消交易并释放供给" : "确认交易已完成"}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        onFinish={async (reason) => {
          if (!pending) return false;
          try {
            await resolveDealCase(
              session,
              pending.row.dealId,
              pending.decision,
              pending.row.version,
              reason,
            );
            message.success("处理已记录");
            setPending(null);
            await actionRef.current?.reload();
            return true;
          } catch (error) {
            message.error(error instanceof Error ? error.message : "处理失败，请刷新后重试");
            return false;
          }
        }}
      />
    </PageContainer>
  );
}
