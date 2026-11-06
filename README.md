# PQCAuth Client

PQCAuth client SDK and browser signer extension for Dora Vota, enabling post-quantum co-signing with existing Cosmos wallets.

**实验性测试网客户端，未经生产安全审计。** 当前实现来自 Dora Vota v1.1.0 的网页原型和独立 Chrome 插件联调版。支持的软件钱包实测范围为 Keplr；不代表支持所有 Cosmos 钱包。

本次整理建立共享协议与交易工具，不是完整 TypeScript SDK 发布。现有源码为 ESM JavaScript，所有 workspace 均设为 `private`，不发布 npm 包。

## 当前能力

| 组件 | 已实现 | 边界 |
| --- | --- | --- |
| `packages/core` | v1.1.0 协议编码、PQC 签名文档、注册 proof、加密备份工具 | 无网络、无浏览器存储；密码学由调用方/固定依赖提供，不是完整交易解码器 |
| `packages/sdk` | 账户会话保护、Direct 返回内容检查、金额精度、单次广播与入块状态处理 | 实验性工具集；无密钥库、无完整 CosmJS signer adapter、无通用链客户端 |
| `apps/playground` | 生成与备份 PQC 密钥、注册、链上核验、双签自转账、经典签名拒绝测试 | **网页持钥，会广播测试网交易**；转账固定给自己 |
| `apps/extension` | 加密日常备份导入、账户匹配、锁定、Keplr 直连探测与网页桥接、签名验签 | **不广播**；尚非离线插件，仍会查询测试网；无通用 dApp provider |
| `tools/backup-cli` | 离线将 v2 加密备份导出为 CLI 所需的扩展私钥 | 输出是权限 `0600` 的明文文件，拒绝覆盖；仅应急使用 |

本机 Keplr 0.13.53 联调中，用户提供的截图显示跨插件直连探测失败、网页桥接取得经典签名并通过本地验签。该结果不等于真实 PQC 双签入块验收。详见 [验证记录](docs/verification.md)。

## 快速开始

要求 Node.js **22.12+**（推荐 `.nvmrc` 中的 Node 24.14.0）、npm workspaces、安装 Keplr 的 Chrome。

```sh
git clone https://github.com/DoraFactory/pqcauth-client.git
cd pqcauth-client
npm ci --ignore-scripts
npm run check
```

`check` 构建两个应用，运行离线测试、Go 签名向量和构建产物检查；不会连接钱包或广播交易。

### 测试网页

```sh
npm start
```

打开 **http://127.0.0.1:8787/**。如果旧原型已占用 8787，请先停止旧服务，或用 `PQC_TEST_PORT=8788 npm start` 启动新端口。不同端口的网页存储彼此隔离；通过加密备份迁移，不要删除旧密钥库。不要使用 `localhost` 别名。

详见 [网页使用说明](apps/playground/README.md)。不要输入 Keplr 助记词，也不要使用主网密钥。

### Chrome 插件

在 `chrome://extensions` 开启开发者模式，选择“加载已解压的扩展程序”，加载 **`apps/extension/dist/`**，点击 **Dora PQC Auth Lab** 打开界面。

桥接实验另开一个终端运行：

```sh
npm run bridge
```

桥接服务固定为 `http://127.0.0.1:8790/pqc-keplr-bridge`，与测试网页 8787 无依赖关系。保留桥接标签页，再回插件操作。详见 [插件说明](apps/extension/README.md)。

换目录加载可能生成新的扩展 ID 和独立存储。备份尚未核对前，不要卸载旧插件或清除其数据；不要复制浏览器内部密钥存储。

## 目录

```text
packages/core/        无网络协议与备份工具
packages/sdk/         无密钥的交易安全工具
apps/playground/      可广播的长期测试网网页原型
apps/extension/       不广播的 Chrome 签名联调插件及临时桥接
fixtures/go-v1.1.0/   原有 Go 生成的公开签名向量
scripts/             构建产物与本地服务检查
tools/backup-cli/     离线备份应急导出
docs/                架构、安全边界、迁移和验证记录
```

## 后续产品方向

目标是 **Explorer / dApp → TypeScript SDK → 独立 PQC 签名插件 → Keplr → 广播**。SDK 协调交易，插件保管 PQC 密钥，Keplr 保管经典密钥。

尚待实现：稳定 TS 类型与 API、CosmJS 适配、站点授权与独立签名确认、通用 provider、离线插件边界、注册/轮换/恢复产品流程、完整端到端验收。**这些是计划，不是本次已交付能力。** 原生 ML-DSA 账户与共识签名不在当前范围。

- [架构与下一阶段](docs/architecture.md)
- [安全边界](SECURITY.md)
- [来源与迁移说明](docs/migration.md)
- [验证记录](docs/verification.md)

## License

Apache-2.0，沿用本仓库的 [LICENSE](LICENSE)。第三方依赖使用各自许可证，打包时保留许可证注释。
