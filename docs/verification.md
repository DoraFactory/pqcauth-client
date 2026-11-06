# 验证记录

## 2026-11-06：独立仓库迁移

本机 Node 24.14.0 / npm 11.9.0：

- npm 安装生成根锁文件，使用 `--ignore-scripts`；安装时报告 0 vulnerabilities，不等于安全审计。
- `npm run check`：两个应用构建成功。
- Node 测试 **31/31 通过**：插件 9，网页安全工具与模拟流程 21，离线备份 CLI 1。
- 原有 Go v1.1.0 向量 **7/7 通过**：签名文档、TxBody、AuthInfo 字节一致；域分离、proof、签名长度等验证。
- 构建产物检查通过：无未打包 workspace 引用；网页与插件依赖同一个协议模块；SDK 不依赖备份模块。
- 随机 loopback 端口启动构建后的网页服务：静态资源可访问、非白名单路径拒绝、跨源配置请求拒绝、无令牌广播请求拒绝。未发出链请求。

第一次迁移测试检出共享备份抽取时误删 TextEncoder 引用，修复后上述检查通过。构建文件不提交，CI 用锁文件重新构建。

自动化使用合成密钥和公开向量。页面流程通过模拟钱包/节点执行真实页面处理函数，不等于真实浏览器签名或链上入块。

CI 配置为 Linux Node 22/24 运行同一 `npm run check`。迁移提交 `1dfe929` 的两组检查均成功：[Actions 记录](https://github.com/DoraFactory/pqcauth-client/actions/runs/42185330678)。随后将 CI Actions 更新为已核实的 Node 24 运行时版本、固定完整提交 SHA，并固定 Ubuntu 24.04；后续提交结果以各自 Actions 记录为准。

## 迁移前的 Chrome/Keplr 人工联调证据

2026-11-06 用户提供的截图（原插件安装包，非迁移后的重新加载验收）：

- 插件直连探测：`injectedProvider=false`，`receivedResponse=false`，错误 `Could not establish connection. Receiving end does not exist.`。
- 本地网页桥接：发现 Keplr **0.13.53**，实际调用来源 `http://127.0.0.1:8790`，能读取账户及链状态。
- 经典 Direct 签名：`classicVerified=true`，`broadcast=false`，`hybrid=false`，`pqcVerified=false`，`timeoutHeight=1`。
- 该 `pqcVerified=false` 表示未参与 PQC 签名，不能标为 PQC 验签失败。

结论仅限：本机原联调包的跨插件消息路径未打通；桥接路径取得并验证了经典签名，没有广播。

未将用户截图、完整地址/诊断导出或个人文件上传仓库。以上为截图所示结果的文字记录，不冒充自动化重现。

## 尚未验收

- 迁移后包在真实 Chrome 中重新加载及完整钱包回归。
- 插件使用真实已注册密钥完成双签验签，或通过通用 SDK 进行真实链上双签。
- Explorer 接入、站点权限、独立审批、完全无网络插件、轮换和恢复 UI。
- 硬件钱包、多签、多 signer、移动端、Firefox、生产安全审计。

历史网页原型的链上结果不自动升级为新仓库、新 SDK 或插件的验收结果。本次迁移没有广播交易、修改链上账户或读取用户密钥备份。
