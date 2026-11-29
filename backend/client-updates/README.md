# 班级小窝大屏客户端更新目录

Windows 大屏客户端通过下面地址检查更新：

```text
http://<服务器地址>:<端口>/client-updates/latest.yml
```

将 `electron-builder` 生成的以下文件放到本目录：

- `ClassNest-LargeScreen-Setup-x.y.z.exe`
- `latest.yml`
- `*.blockmap`

不要把安装包提交到 Git（已在 `.gitignore` 中忽略），部署时上传到服务器即可。

客户端登录时会使用所填服务器地址自动设置更新源；更新包版本号必须大于客户端当前版本。
