# 班级小窝课表同步 ClassIsland 插件

从班级小窝 Windows 大屏客户端的本机接口读取课程表，并写入 ClassIsland。

## 对应关系

| 班级小窝 | ClassIsland |
| --- | --- |
| 课程 | 课程（TimeType 0） |
| 自习 | 课程，科目为「自习」 |
| 课间 | 课间（TimeType 1） |
| 午休 | 课间，课间名称为「午休」 |

## 前置条件

1. 启动班级小窝大屏客户端，并使用服务器地址 + 班级令牌登录。
2. 大屏客户端会在本机监听：

```text
http://127.0.0.1:32123/timetable
```

3. 安装本插件后，插件每 15 秒读取一次课表；数据变化时同步到 ClassIsland。

插件会创建 7 个以 `[班级小窝] 周X` 命名的课表，并自动按星期启用。重新同步时会替换这些课表，不会删除其他课表。

## 构建

```bash
dotnet restore
dotnet build -c Release
```

需要 .NET 8 SDK。构建产物中的 `.cipx` 插件包可直接在 ClassIsland 插件页安装。
