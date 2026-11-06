# 架构与实施顺序

## 本次迁移后的实际依赖

```mermaid
flowchart TD
  Web[Playground 网页原型] --> SDK[SDK 交易安全工具]
  Web --> Backup[Core 备份工具]
  Web --> Protocol[Core 协议编码]
  Ext[Chrome 插件联调版] --> Backup
  Ext --> Protocol
  SDK --> Bytes[Core 字节工具]
  Ext --> Bridge[临时 localhost 桥接]
  Bridge --> Keplr[Keplr]
  Web --> Keplr
```

网页原型仍然持钥并广播；插件仍然联网查询，使用临时桥接，只做过期交易签名测试。共享代码不改变这两条流程的权限边界。

## 目标架构（未完成）

```mermaid
sequenceDiagram
  actor User as 用户
  participant UI as Explorer 或独立 PQC 网页
  participant SDK as PQCAuth TypeScript SDK
  participant Signer as PQC 插件
  participant Keplr
  participant Chain as Dora Vota
  User->>UI: 发起交易
  UI->>SDK: 构造请求
  SDK->>Chain: 查询与模拟
  SDK->>Signer: 请求对确定的交易签名
  Signer->>User: 独立解析并展示交易、解锁确认
  User->>Signer: 批准
  Signer-->>SDK: PQC 签名
  SDK->>Keplr: 带 PQC 授权的 Direct 交易
  Keplr->>User: 经典签名确认
  Keplr-->>SDK: 经典签名
  SDK->>SDK: 核对返回内容并验签
  SDK->>Chain: 广播并查询结果
  SDK-->>UI: 状态与哈希
```

插件负责密钥与交易确认，SDK 只协调公开数据和签名。Explorer 可被其他授权 dApp 替代。插件不得直接相信网页提供的文字摘要；需从待签字节解析并核对实际内容，内容变化后重新确认。注册、恢复等管理操作需要专门审批语义。

## 下一阶段

1. 确定 TypeScript API、数据模型与 CosmJS 适配边界；新增互操作测试后再发布版本。
2. 实现网页到插件的 provider：逐站点授权、请求 ID、请求生命周期、账户切换失效、重复请求/并发控制、限长与方法白名单。
3. 插件内独立解析交易及确认，明确不支持的消息直接拒绝；不能只添加一个接受任意 bytes 的签名接口。
4. 将联网查询/广播留在 SDK/网页；离线插件基于本地账户绑定核对数据。它无法独立确认最新链状态，需要明确可信输入/证明方案，不冒充轻客户端。
5. 通过专用测试账户完成注册、双签、拒绝、备份恢复、轮换等真实链验收，再接入 Explorer。
6. 审计、分发与更新安全。恢复密钥考虑真正断网设备生成和使用。

原生 ML-DSA Cosmos 账户、共识密钥、移动端及全钱包替代不在这阶段范围内。
