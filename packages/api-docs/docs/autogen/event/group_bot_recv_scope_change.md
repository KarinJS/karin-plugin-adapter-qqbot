# [#](#机器人接收消息范围变更) 机器人接收消息范围变更

机器人的消息接收范围发生变化时触发。

## [#](#事件) 事件

|字段|值|
|---|---|
|事件名|GROUP\_BOT\_RECV\_SCOPE\_CHANGE|
|Intent|GROUP\_AND\_C2C\_EVENT (1<<25)|

### [#](#事件体) 事件体

|名称|类型|描述|
|---|---|---|
|timestamp|integer|事件时间戳（Unix 秒）|
|group\_openid|string|群 OpenID|
|bot\_openid|string|机器人 OpenID|
|op\_member\_openid|string|操作者 OpenID|
|recv\_msg\_setting|string|变更后：all / only\_mention / mention\_and\_context|
|previous\_recv\_msg\_setting|string|变更前|

### [#](#事件示例) 事件示例

**机器人接收消息范围变更**

```text
{
  "timestamp": 1796119332,
  "group_openid": "C9E1A2F3B4D5E6F7A8B9C0D1E2F3A4B5",
  "bot_openid": "A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4",
  "op_member_openid": "E7F8A9B0C1D2E3F4A5B6C7D8E9F0A1B2",
  "recv_msg_setting": "all",
  "previous_recv_msg_setting": "only_mention"
}
```

1  
2  
3  
4  
5  
6  
7  
8

← [机器人主动消息开关变更](/wiki/develop/api-v2/autogen/event/group_bot_proactive_msg_change.html) [机器人管理员权限变更](/wiki/develop/api-v2/autogen/event/group_bot_permission_change.html) →

手机QQ扫码
![开发者社区](https://guild-1251316161.cos.ap-guangzhou.myqcloud.com/miniapp/icons/qq_guild_developer_doc.png)

加入官方频道开发者社区