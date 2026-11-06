# @dorafactory/pqcauth-sdk

从网页原型提取的无密钥交易安全工具，**尚不是完整 CosmJS TypeScript SDK**。源码为 ESM JavaScript，API 不稳定且未发布。

目前导出：`Session`、`assertSigned`、`txResult`、`isExpectedRejection`、`isMissingPolicy`、`parseDora`、`formatDora`、`submitOnce`。

`assertSigned` 只检查 Direct 文档、公钥和签名格式，**不执行密码学验签**；调用方仍需验签。`submitOnce` 接收注入的广播/查询/持久化回调，不自行选择 RPC 或管理私钥。`isMissingPolicy` 暂时匹配目标 v1.1.0 的精确错误响应。

未来在此加入类型化链客户端、费用构造、PQC provider 和 Keplr 协调；不要把网页内部的密钥解锁逻辑迁入这里。
