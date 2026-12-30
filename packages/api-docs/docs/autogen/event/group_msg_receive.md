# [#](#群聊消息接收开启【已下线】) 群聊消息接收开启【已下线】

群管理员在机器人资料页操作开启通知时触发。

> 该事件已下线，已合并至 [机器人接收消息范围变更](/wiki/develop/api-v2/autogen/event/group_bot_recv_scope_change.html)（`GROUP_BOT_RECV_SCOPE_CHANGE`）事件。

## [#](#事件) 事件

|字段|值|
|---|---|
|事件名|GROUP\_MSG\_RECEIVE|
|Intent|GROUP\_AND\_C2C\_EVENT (1<<25)|

### [#](#事件体) 事件体

|名称|类型|描述|
|---|---|---|
|timestamp|integer|操作时间戳（Unix 秒）|
|group\_openid|string|群 OpenID|
|op\_member\_openid|string|操作群成员 OpenID|

### [#](#事件示例) 事件示例

**群消息接收开启**

```text
{
  "timestamp": 1784276800,
  "group_openid": "A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4",
  "op_member_openid": "A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4"
}
```

1  
2  
3  
4  
5

← [机器人管理员权限变更](/wiki/develop/api-v2/autogen/event/group_bot_permission_change.html) [群聊消息接收关闭【已下线】](/wiki/develop/api-v2/autogen/event/group_msg_reject.html) →

手机QQ扫码
![开发者社区](https://guild-1251316161.cos.ap-guangzhou.myqcloud.com/miniapp/icons/qq_guild_developer_doc.png)

加入官方频道开发者社区