# Contract Change Workflow

适用于：新增/修改 BFF action、REST endpoint、Zod/runtime schema、错误码、分页/游标、客户端消费类型。

## 先确认

- 是否已经有等价 action / schema；
- 调用方是谁：WAPP / admin / worker / webhook；
- auth / actor / school scope；
- 是否改变业务事实；
- 是否要求幂等；
- 是否需要版本兼容。

## Contract-first 顺序

```text
Input runtime schema
→ Output runtime schema
→ TypeScript type
→ stable error codes
→ fixture / contract test
→ domain interface
→ router/runtime binding
→ frontend/admin consumer
```

不要只改 TypeScript interface 而没有 runtime validation；不要让调用方自己补猜测字段。

## 每个写操作必须明确

- Actor：谁能调用；
- Resource：操作什么；
- Preconditions：允许哪些状态/版本；
- Idempotency：重复请求结果是什么；
- Concurrency：并发冲突返回什么；
- Side effects：DB / outbox / notification / projection；
- Error codes：调用方可稳定分支处理；
- Sensitive fields：哪些字段禁止返回客户端。

## 兼容规则

- 优先 additive change；删除/改义字段前确认所有 consumer。
- optional 与 nullable 不混用。
- cursor / enum / reason code 必须稳定可解释。
- 冻结 Spec 若与当前决策冲突，不得悄悄改正文；形成明确决策/ADR 或让用户确认。

## 验收

至少完成：

- runtime schema 正反例；
- contract test / fixture；
- router 输入输出测试；
- 客户端类型消费不使用 `any` 绕过；
- 新错误码有用户侧映射或明确 fallback；
- `pnpm typecheck && pnpm test` 通过。