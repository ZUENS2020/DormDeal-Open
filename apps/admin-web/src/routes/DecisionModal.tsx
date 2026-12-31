import { ModalForm, ProFormTextArea } from "@ant-design/pro-components";

export function DecisionModal({
  open,
  title,
  onOpenChange,
  onFinish,
}: {
  open: boolean;
  title: string;
  onOpenChange: (open: boolean) => void;
  onFinish: (reason: string) => Promise<boolean>;
}) {
  return (
    <ModalForm<{ reason: string }>
      title={title}
      open={open}
      width={480}
      modalProps={{ destroyOnClose: true }}
      onOpenChange={onOpenChange}
      onFinish={async (values) => onFinish(values.reason.trim())}
    >
      <ProFormTextArea
        name="reason"
        label="原因"
        placeholder="至少 8 个字，会写入审计日志"
        rules={[
          { required: true, message: "请填写原因" },
          { min: 8, message: "原因至少 8 个字" },
        ]}
        fieldProps={{ maxLength: 200, showCount: true, autoSize: { minRows: 3, maxRows: 6 } }}
      />
    </ModalForm>
  );
}
