# Android 签名信息

- 应用包名 / Application ID：`classpanel.blueberrycloud.xyz`
- 密钥别名：`classpanel.blueberrycloud.xyz`
- 证书主题：`CN=classpanel.blueberrycloud.xyz, OU=ClassPanel, O=BlueberryCloud, C=CN`
- 证书 SHA-256：
  `FF:D2:EB:65:58:34:CA:87:91:DD:A2:E1:9A:C7:57:4D:38:FE:BA:39:77:39:EE:34:64:E8:82:71:1A:C4:9F:D0`

公开证书：[classpanel-blueberrycloud.crt](classpanel-blueberrycloud.crt)

私钥 `keystore/classpanel-blueberrycloud.jks` 和密码文件 `keystore.properties` 已被 `.gitignore` 排除，不会提交到仓库。请离线备份这两个文件；丢失后将无法用同一签名发布升级包。

构建：

```bash
cp keystore.properties.example keystore.properties
# 填入自己的密码和 keystore 路径
./gradlew assembleRelease
```
