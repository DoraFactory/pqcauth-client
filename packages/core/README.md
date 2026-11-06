# @dorafactory/pqcauth-core

实验性、未发布的 ESM JavaScript workspace。

- `/protocol`：v1.1.0 固定消息与签名文档编码；显式传入 ML-DSA 实现的签名 helpers。不是通用 protobuf 解码器，不要用于未解析的任意消息。
- `/bytes`：编码、哈希和旧 v2 存储键兼容工具。
- `/backup`：v2 PBKDF2/AES-GCM 密钥备份与带会话检查的存储 helper。只有签名器/原型持钥界面应调用它；交易协调 SDK 不依赖它。

没有网络或全局浏览器存储访问。`saveNewSeed` 使用调用方显式传入的存储和会话对象。协议金额/序号请使用整数十进制字符串或 bigint，避免 Number 精度损失。

`npm run check:vectors` 在根目录运行原有 Go v1.1.0 公开签名向量。未声明兼容所有 Cosmos 消息、钱包、PQC 算法或链版本。
