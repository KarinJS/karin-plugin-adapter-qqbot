# [#](#机器人主动消息开关变更) 机器人主动消息开关变更

群主或管理员开启或关闭机器人主动消息能力时触发。

## [#](#事件) 事件

|字段|值|
|---|---|
|事件名|GROUP\_BOT\_PROACTIVE\_MSG\_CHANGE|
|Intent|GROUP\_AND\_C2C\_EVENT (1<<25)|

### [#](#事件体) 事件体

|名称|类型|描述|
|---|---|---|
|timestamp|integer|事件时间戳（秒）|
|group\_openid|string|群 openid|
|bot\_openid|string|机器人 openid|
|op\_member\_openid|string|操作者 openid|
|allow\_proactive\_msg|boolean|变更后是否允许主动消息|
|previous\_allow\_proactive\_msg|boolean|变更前是否允许主动消息|

### [#](#事件示例) 事件示例

**机器人主动消息开关变更**

```text
{
  "timestamp": 1796119332,
  "group_openid": "C9E1A2F3B4D5E6F7A8B9C0D1E2F3A4B5",
  "bot_openid": "A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4",
  "op_member_openid": "E7F8A9B0C1D2E3F4A5B6C7D8E9F0A1B2",
  "allow_proactive_msg": false,
  "previous_allow_proactive_msg": true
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

← [机器人退出群聊](/wiki/develop/api-v2/autogen/event/group_del_robot.html) [机器人接收消息范围变更](/wiki/develop/api-v2/autogen/event/group_bot_recv_scope_change.html) →

手机QQ扫码
![开发者社区](https://guild-1251316161.cos.ap-guangzhou.myqcloud.com/miniapp/icons/qq_guild_developer_doc.png)

加入官方频道开发者社区