# [#](#群消息-全量模式) 群消息（全量模式）

当机器人开启了"接收所有消息"功能后，群里的每一条消息（不限于@机器人）都会推送此事件。 各字段含义与 GROUP\_AT\_MESSAGE\_CREATE 完全一致。

## [#](#事件) 事件

|字段|值|
|---|---|
|事件名|GROUP\_MESSAGE\_CREATE|
|Intent|GROUP\_AND\_C2C\_EVENT (1<<25)|

### [#](#事件体) 事件体

|名称|类型|描述|
|---|---|---|
|id|string|消息 ID，可用于被动回复和撤回|
|author|[GroupUser](#schema-groupuser)|发送者|
|content|string|消息文本内容。<br />消息中 @ 某成员时，会替换为 `<@` + 该成员的 member\_openid + `>`（如 `<@7A3B9C1D5E2F4A6B8C0D1E3F5A7B9C2D>`）；<br />消息中 @全体成员时，会替换为 `<@all>`。<br />被 @ 的成员列表见 mentions 字段。<br />message\_type=104 时为戳一戳文案|
|group\_openid|string|群 OpenID|
|timestamp|string|消息发送时间，RFC3339 格式|
|message\_type|integer|消息内容类型|
|message\_scene|[MessageScene](#schema-messagescene)|消息场景上下文|
|attachments|\[\][MessageAttachment](#schema-messageattachment)|消息附件|
|mentions|\[\][GroupMentionsUser](#schema-groupmentionsuser)|消息中@的用户列表|
|ark\_data|[ARKData](#schema-arkdata)|结构化卡片消息数据|
|msg\_elements|\[\][MsgElement](#schema-msgelement)|消息元素列表|
|union\_group\_openid|string|跨应用关联群openid，当绑定了3方应用时有效|
|nudge|[Nudge](#schema-nudge)|戳一戳信息。仅 message\_type=104 时返回|

**GroupUser**

|名称|类型|描述|
|---|---|---|
|id|string|用户唯一标识（OpenID 格式）|
|username|string|用户昵称|
|avatar|string|用户头像 URL|
|bot|boolean|是否为机器人|
|union\_openid|string|跨应用关联用户openid，当绑定了3方应用时有效|
|member\_openid|string|群成员 OpenID|
|member\_role|string|群内角色。member=普通成员, admin=管理员, owner=群主|
|member\_nickname|string|群场景：用户在群内的昵称|

**MessageScene**

|名称|类型|描述|
|---|---|---|
|source|string|场景来源。default=默认聊天窗口|
|ext|\[\]string|扩展数据列表，key=value 格式: msg\_idx=消息索引, 用于引用场景 ref\_msg\_idx=引用的消息索引 auth\_token=鉴权令牌|

**MessageAttachment**

|名称|类型|描述|
|---|---|---|
|url|string|附件下载 URL|
|filename|string|文件名|
|width|integer|图片宽度（像素），非图片附件无此字段|
|height|integer|图片高度（像素），非图片附件无此字段|
|size|integer|文件大小（字节）|
|content\_type|string|附件内容类型（MIME 类型）: voice=语音消息 image/jpeg=JPEG 图片 image/png=PNG 图片 image/gif=GIF 图片 video/mp4=MP4 视频 file=群文件|
|voice\_wav\_url|string|语音消息 SILK 等转换后的 WAV 文件 URL|
|asr\_refer\_text|string|语音消息 ASR 参考结果|

**GroupMentionsUser**

|名称|类型|描述|
|---|---|---|
|id|string|用户唯一标识（OpenID 格式）|
|username|string|用户昵称|
|bot|boolean|是否为机器人|
|member\_openid|string|群成员 OpenID（群聊场景使用）|
|member\_role|string|群内角色。member=普通成员, admin=管理员, owner=群主|
|is\_you|boolean|是否是@的当前bot|
|scope|string|all：@全体成员，single：指定@对象|
|member\_nickname|string|用户在群内的昵称|

**ARKData**

|名称|类型|描述|
|---|---|---|
|prompt|string|卡片消息中的用户操作提示文本|
|ark\_type|string|卡片消息类型标识: tuwen = 图文 H5（如快手分享链接） feed = 图文卡片（群相册、频道帖子、分享卡片） miniapp = 小程序（微信小程序、QQ 小程序、哔哩哔哩等） map = 位置卡片 contact\_card = 好友名片 video\_share = 视频分享 music\_together = 一起听歌 picture = 图片|
|ark\_name|string|卡片消息类型的中文名称，如"图文 H5"、"小程序"、"图文卡片"|
|fields|object|卡片消息字段，常见键名: tag/tags=来源标签, title=标题, desc=描述, jump\_url=跳转链接, preview=预览图, source=来源名称, source\_logo=来源图标, tag\_icon=标签图标, nickname=昵称, avatar=头像, address=地址|

**MsgElement**

|名称|类型|描述|
|---|---|---|
|msg\_idx|string|消息元素在列表中的引用消息索引|
|message\_type|integer|消息内容类型: 0=普通文本, 3=结构化卡片, 101=并行消息, 102=聊天记录, 103=引用消息|
|content|string|消息正文内容|
|attachments|\[\][MessageAttachment](#schema-messageattachment)|该元素携带的附件|
|ark\_data|[ARKData](#schema-arkdata)|结构化卡片消息数据（message\_type=3 时有值）|
|msg\_elements|\[\][MsgElement](#schema-msgelement)|嵌套消息元素列表（递归结构）|

**Nudge**

|名称|类型|描述|
|---|---|---|
|from|[GroupNudgeUser](#schema-groupnudgeuser)|戳一戳发起者|
|to|[GroupNudgeUser](#schema-groupnudgeuser)|戳一戳接收者|
|action|string|动作文案。当前默认是 「戳一戳」。|

**GroupNudgeUser**

|名称|类型|描述|
|---|---|---|
|id|string|用户 OpenID，群聊等于 member\_openid|
|username|string|用户名称|
|member\_openid|string|群成员 OpenID|
|member\_nickname|string|群昵称；未设置群昵称时回落为用户名称|
|union\_openid|string|用户统一 OpenID|
|bot|boolean|是否机器人|
|is\_you|boolean|是否当前机器人自己|

### [#](#事件示例) 事件示例

**示例1**

```text
{
  "id": "ROBOT1.0_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "author": {
    "id": "A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4",
    "member_openid": "A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4",
    "member_role": "member",
    "username": "小明",
    "bot": false
  },
  "content": "大家早上好呀",
  "group_openid": "B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4E5",
  "message_type": 0,
  "timestamp": "2026-07-21T08:00:00+08:00",
  "message_scene": {
    "source": "default",
    "ext": [
      "msg_idx=REFIDX_xxxxxxxxxxxxxxx==",
      "auth_token=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
    ]
  }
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

**示例2**

```text
{
  "id": "ROBOT1.0_yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy",
  "author": {
    "id": "C3D4E5F6A1B2C3D4E5F6A1B2C3D4E5F6",
    "member_openid": "C3D4E5F6A1B2C3D4E5F6A1B2C3D4E5F6",
    "member_role": "owner",
    "username": "小红",
    "bot": false
  },
  "content": "分享一张今天的风景照",
  "group_openid": "B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4E5",
  "message_type": 0,
  "timestamp": "2026-07-21T09:30:00+08:00",
  "attachments": [
    {
      "content_type": "image/jpeg",
      "filename": "photo.jpg",
      "url": "https://multimedia.nt.qq.com.cn/download?appid=xxx&fileid=xxx&rkey=xxx&spec=0",
      "width": 1920,
      "height": 1080,
      "size": 256000
    }
  ],
  "message_scene": {
    "source": "default",
    "ext": [
      "msg_idx=REFIDX_yyyyyyyyyyyyyyy==",
      "auth_token=yyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyyy"
    ]
  }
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
23  
24  
25  
26  
27  
28  
29  
30  
31

**示例3**

```text
{
  "id": "ROBOT1.0_zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz",
  "author": {
    "id": "D4E5F6A1B2C3D4E5F6A1B2C3D4E5F6A1",
    "member_openid": "D4E5F6A1B2C3D4E5F6A1B2C3D4E5F6A1",
    "member_role": "admin",
    "username": "小华",
    "bot": false
  },
  "content": " ",
  "group_openid": "B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4E5",
  "message_type": 103,
  "timestamp": "2026-07-21T10:10:00+08:00",
  "msg_elements": [
    {
      "content": "=== 消息 1 ===\n[消息内容] 今天的学习计划已完成\n\n=== 消息 2 ===\n[消息内容] 很棒！继续保持，明天继续加油\n\n=== 消息 3 ===\n[消息内容] 好的，一起进步！"
    }
  ],
  "message_scene": {
    "source": "default",
    "ext": [
      "msg_idx=REFIDX_zzzzzzzzzzzzzzz==",
      "auth_token=zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz",
      "ref_msg_idx=TMP_xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
    ]
  }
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
23  
24  
25  
26  
27

**示例4：戳一戳**

```text
{
  "id": "ROBOT1.0_xxxxxxxx",
  "content": "小华戳了戳你",
  "timestamp": "2026-12-24T21:53:39+08:00",
  "author": {
    "id": "MEMBER_OPENID",
    "username": "小华",
    "member_openid": "MEMBER_OPENID",
    "member_nickname": "小华",
    "union_openid": "USER_UNION_OPENID"
  },
  "group_openid": "GROUP_OPENID",
  "message_type": 104,
  "nudge": {
    "from": {
      "id": "MEMBER_OPENID",
      "username": "小华",
      "member_openid": "MEMBER_OPENID",
      "member_nickname": "小华",
      "union_openid": "USER_UNION_OPENID"
    },
    "to": {
      "id": "BOT_MEMBER_OPENID",
      "username": "机器人123",
      "bot": true,
      "member_openid": "BOT_MEMBER_OPENID",
      "is_you": true,
      "member_nickname": "机器人123",
      "union_openid": "BOT_UNION_OPENID"
    },
    "action": "戳一戳"
  },
  "union_group_openid": "GROUP_UNION_OPENID"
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
23  
24  
25  
26  
27  
28  
29  
30  
31  
32  
33  
34

← [撤回群聊消息](/wiki/develop/api-v2/autogen/api/v2_groups_group_openid_messages_message_id.delete.html) [群@机器人消息](/wiki/develop/api-v2/autogen/event/group_at_message_create.html) →

手机QQ扫码
![开发者社区](https://guild-1251316161.cos.ap-guangzhou.myqcloud.com/miniapp/icons/qq_guild_developer_doc.png)

加入官方频道开发者社区