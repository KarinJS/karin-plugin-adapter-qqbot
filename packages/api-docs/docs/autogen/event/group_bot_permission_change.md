# [#](#机器人管理员权限变更) 机器人管理员权限变更

群管理修改机器人的管理员权限项时触发，一次操作修改的多项权限在同一事件内下发。

## [#](#事件) 事件

|字段|值|
|---|---|
|事件名|GROUP\_BOT\_PERMISSION\_CHANGE|
|Intent|GROUP\_AND\_C2C\_EVENT (1<<25)|

### [#](#事件体) 事件体

|名称|类型|描述|
|---|---|---|
|timestamp|integer|事件时间戳（Unix 秒）|
|group\_openid|string|群 OpenID|
|bot\_openid|string|机器人 OpenID|
|op\_member\_openid|string|操作者 OpenID|
|changes|\[\][BotPermissionChangeItem](#schema-botpermissionchangeitem)|本次变更的权限项|

**BotPermissionChangeItem**

|名称|类型|描述|
|---|---|---|
|permission|string|remove\_member / recall\_others\_message / at\_all\_members（与查询接口 permission 同一套）|
|enabled|boolean|变更后是否开启|

### [#](#事件示例) 事件示例

**机器人管理员权限变更**

```text
{
  "timestamp": 1796119332,
  "group_openid": "C9E1A2F3B4D5E6F7A8B9C0D1E2F3A4B5",
  "bot_openid": "A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4",
  "op_member_openid": "E7F8A9B0C1D2E3F4A5B6C7D8E9F0A1B2",
  "changes": [
    {
      "permission": "recall_others_message",
      "enabled": true
    }
  ]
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
9  
10  
11  
12

← [机器人接收消息范围变更](/wiki/develop/api-v2/autogen/event/group_bot_recv_scope_change.html) [群聊消息接收开启【已下线】](/wiki/develop/api-v2/autogen/event/group_msg_receive.html) →

手机QQ扫码
![开发者社区](https://guild-1251316161.cos.ap-guangzhou.myqcloud.com/miniapp/icons/qq_guild_developer_doc.png)

加入官方频道开发者社区