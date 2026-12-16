# [#](#群成员角色变更) 群成员角色变更

机器人在群内的角色发生变化（被设为管理员或取消管理员）时触发；被设为管理员时携带当前管理员权限快照。

## [#](#事件) 事件

|字段|值|
|---|---|
|事件名|GROUP\_MEMBER\_ROLE\_CHANGE|
|Intent|GROUP\_AND\_C2C\_EVENT (1<<25)|

### [#](#事件体) 事件体

|名称|类型|描述|
|---|---|---|
|timestamp|integer|事件时间戳（Unix 秒）|
|group\_openid|string|群 OpenID|
|member\_openid|string|被变更成员的 openid|
|op\_member\_openid|string|操作者 openid|
|member\_role|string|变更后角色：member / admin / owner|
|previous\_member\_role|string|变更前角色|
|admin\_permissions|\[\][BotPermissionItem](#schema-botpermissionitem)|当前管理员权限快照（查询失败时为空）|

**BotPermissionItem**

|名称|类型|描述|
|---|---|---|
|permission|string|权限项：remove\_member / recall\_others\_message / at\_all\_members|
|group\_authorized|boolean|群主是否授权机器人使用该项|

### [#](#事件示例) 事件示例

**群成员角色变更**

```text
{
  "timestamp": 1796119332,
  "group_openid": "C9E1A2F3B4D5E6F7A8B9C0D1E2F3A4B5",
  "member_openid": "A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4",
  "op_member_openid": "E7F8A9B0C1D2E3F4A5B6C7D8E9F0A1B2",
  "member_role": "admin",
  "previous_member_role": "member",
  "admin_permissions": [
    {
      "permission": "remove_member",
      "group_authorized": true
    },
    {
      "permission": "recall_others_message",
      "group_authorized": true
    },
    {
      "permission": "at_all_members",
      "group_authorized": false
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
13  
14  
15  
16  
17  
18  
19  
20  
21  
22

← [群成员退出](/wiki/develop/api-v2/autogen/event/group_member_remove.html) [用户申请加群事件](/wiki/develop/api-v2/autogen/event/group_join_request.html) →

手机QQ扫码
![开发者社区](https://guild-1251316161.cos.ap-guangzhou.myqcloud.com/miniapp/icons/qq_guild_developer_doc.png)

加入官方频道开发者社区