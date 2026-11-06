# 来源与迁移记录

日期：2026-11-06。

源仓库：[DoraFactory/doravota](https://github.com/DoraFactory/doravota)，迁移时 checkout HEAD 为 `a291420502485931e5e4662e65e4d4fda9892b01`。本次源客户端位于本地未跟踪的 `tools/pqcauth-web-signer` 与 `tools/pqcauth-extension`，**不能声称这些文件已存在于该 commit**；下面记录关键源文件 SHA-256 作为本次输入快照标识。

目标链协议为 Dora Vota v1.1.0，应用配置固定节点 commit `7cd976b85de27f43fc06cc434299567f30ef23ca`。协议编码依据该版本的 `x/pqcauth/types/signing.go`、`canonical_tx.go` 与 ML-DSA 验证约定。原始仓库及本次仓库均使用 Apache-2.0。

## 迁移映射

| 原始内容 | 当前位置 |
| --- | --- |
| 网页 `pqc.js`、插件 `src/protocol.js` | `packages/core/src/protocol.js`，保留插件增加的 timeout height 参数，默认零编码与原网页一致 |
| 网页 `client-core.js` | 拆分为 core 字节/备份模块和 sdk 无密钥交易工具；网页保留薄导出层 |
| 插件重复 PBKDF2/AES-GCM 解密 | 改为调用共享 core 备份模块；继续独立检查角色与链上公钥 |
| 网页界面、受限服务与流程测试 | `apps/playground`，构建到 dist 后服务；不再服务源码 |
| 插件源码、临时桥接、测试 | `apps/extension`，独立构建到 dist |
| 两份重复公开 Go 向量 | 合并为 `fixtures/go-v1.1.0` |
| 备份 CLI 与测试 | `tools/backup-cli` |

未迁入：旧 `index.html` / Python helper / setup / gas 比较工具、node_modules、构建 bundle、真实备份、浏览器配置、个人诊断记录、链数据、CLI 二进制。旧 IMPLEMENTATION-PLAN 未作为现行计划复制，现行范围以 architecture.md 与 README 为准。

仅在新仓库组织副本。原链仓库的原型、运行中的服务、用户未提交更改及已安装插件保持原状。新路径加载插件可能改变扩展 ID；网页同 origin 会复用原本存储，换端口则隔离。迁移密钥必须通过用户主动导出/导入的加密备份。

## 源文件指纹

路径相对源仓库的 `tools/`。

| 文件 | SHA-256 |
| --- | --- |
| `pqcauth-web-signer/pqc.js` | `5d74c5ebe63723c9d9d93b849b9b68cf5ca72490aa10cc04236d979af8355b9f` |
| `pqcauth-web-signer/client-core.js` | `377efe4bdf12b8c31e960b5474a8e1b09ec1b7801c07af8ad71f5aaa24698894` |
| `pqcauth-web-signer/browser-app.js` | `78b3f802126e66fcbed2eedae21da1cc67e89917f9cc16ec38fdbd80aedc49f2` |
| `pqcauth-web-signer/testnet-server.mjs` | `bbcf2d74bd46e3a7df3a0ad7cd9f6b581458250fe7ac91c54044c51234b72665` |
| `pqcauth-extension/src/protocol.js` | `608dc40743bb755959b68bdf271c0ebd356ad537cc19e1e3b9c151431c29aa0d` |
| `pqcauth-extension/src/core.js` | `f9033e0280169a57143f6cba7bd5310521579954e31dd667e8e73eba0aa7082a` |
| `pqcauth-extension/src/app.js` | `69c70fc9ca52675af49928f648e260e22063bb23e11ff92c3d0215ef7603b87a` |
| `pqcauth-extension/manifest.json` | `4b0284392efafd45b33e2df7d4fff2b2f0186d95ab6af97e95f62b4b1c5e375a` |
