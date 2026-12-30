# [#](#流式发送单聊消息) 流式发送单聊消息

流式分批发送单聊消息。每个分片使用相同 stream\_msg\_id， index 从0递增。支持 markdown 内容格式。

## [#](#请求) 请求

### [#](#基础信息) 基础信息

|字段|值|
|---|---|
|HTTP URL|/v2/users/{user\_openid}/stream\_messages|
|HTTP Method|POST|
|接口频率限制|50 QPS|

## [#](#路径参数) 路径参数

|名称|类型|必填|描述|
|---|---|---|---|
|user\_openid|string|是||

## [#](#请求体) 请求体

|名称|类型|必填|描述|
|---|---|---|---|
|input\_mode|string|否|输入模式。 append（默认）：ContentRaw 拼接到 Pending。 replace：ContentRaw 为当前全量正文，须以上游已下发前缀 SentContent 开头；合并后 Pending 仅存未下发后缀。|
|input\_state|integer|否|输入状态。1=生成中，10=生成结束 11=自动建议生成中,20=消息发送完成 注意:如果需要发送自动建议,则发送完正文后,不能发送状态10.|
|index|integer|否|分片序号，从0递增|
|content\_type|string|否|内容格式类型 text: 文本消息 markdown：MarkDown消息|
|content\_raw|string|否|Markdown 格式的文本内容|
|event\_id|string|否|被动回复事件ID（与 msg\_id 二选一）|
|msg\_id|string|否|被动回复消息ID（与 event\_id 二选一）|
|stream\_msg\_id|string|否|流式消息ID。第一条由服务端生成并返回，后续分片需携带上一分片返回的 id|
|msg\_seq|integer|否|消息序号，用于去重|
|is\_wakeup|boolean|否|是否为召回消息。true 时不校验 msg\_id/event\_id 有效期|
|suggest\_prompt|\[\][SuggestPrompt](#schema-suggestprompt)|否|自动建议结构 一个消息最多3个自动建议，每条建议最多为20个汉字，不能为空。 注意:只有在状态为20的消息中携带此字段.|

**SuggestPrompt**

|名称|类型|必填|描述|
|---|---|---|---|
|text|string|否|建议文本，点击后直接作为用户消息发送|

### [#](#请求示例) 请求示例

**首片消息 (input\_state=1, index=0)**

```text
POST /v2/users/A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4/stream_messages
{
  "input_mode": "replace",
  "input_state": 1,
  "index": 0,
  "content_type": "markdown",
  "content_raw": "正在生成回答，请稍候",
  "msg_id": "ROBOT1.0_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "msg_seq": 1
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

**续片消息 (input\_state=1, index=1)**

```text
POST /v2/users/A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4/stream_messages
{
  "input_mode": "replace",
  "input_state": 1,
  "index": 1,
  "content_type": "markdown",
  "content_raw": "正在生成回答，请稍候。目前已完成大部分内容",
  "msg_id": "ROBOT1.0_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "stream_msg_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "msg_seq": 1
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

**结束片消息 (input\_state=10)**

```text
POST /v2/users/A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4E5F6A1B2C3D4/stream_messages
{
  "input_mode": "replace",
  "input_state": 10,
  "index": 2,
  "content_type": "markdown",
  "content_raw": "正在生成回答，请稍候。目前已完成全部内容，以下是最终结果。",
  "msg_id": "ROBOT1.0_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "stream_msg_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "msg_seq": 1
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

**带自动建议的流式消息**

```text
{"input_mode":"append","input_state":1,"index":0,"content_type":"markdown","content_raw":"流式被动回复：正文第1片。","msg_id":"ROBOT1.0_tDO0AVoWi49oDfq3wQuJvbmjxXuoFxsC3mISq3xOQDmS0cm04hBogVPmBFVgHnShFnWthU1aMjxM6Mek2oD.arK7vOIcYRDE9IfsMXwqNnE!","msg_seq":1}

{"input_mode":"append","input_state":1,"index":1,"content_type":"markdown","content_raw":"正文第2片，正文结束。","msg_id":"ROBOT1.0_tDO0AVoWi49oDfq3wQuJvbmjxXuoFxsC3mISq3xOQDmS0cm04hBogVPmBFVgHnShFnWthU1aMjxM6Mek2oD.arK7vOIcYRDE9IfsMXwqNnE!","msg_seq":2,"stream_msg_id":"736a3676-867d-484b-bfc3-f32e2c5e8bca"}

{
  "input_mode":"append",
  "input_state":20,
  "index":2,
  "content_type":"markdown",
  "content_raw":"",
  "msg_id":"ROBOT1.0_tDO0AVoWi49oDfq3wQuJvbmjxXuoFxsC3mISq3xOQDmS0cm04hBogVPmBFVgHnShFnWthU1aMjxM6Mek2oD.arK7vOIcYRDE9IfsMXwqNnE!",
  "msg_seq":3,
  "stream_msg_id":"736a3676-867d-484b-bfc3-f32e2c5e8bca",
  "suggest_prompt":[
    {"text":"继续展开讲讲"},
    {"text":"换成更短的版本"},
    {"text":"这段能用在哪些场景？"}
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

## [#](#响应) 响应

### [#](#响应体) 响应体

|名称|类型|描述|
|---|---|---|
|id|string|消息ID。首条返回 stream\_msg\_id，用于后续分片|
|timestamp|string|消息发送时间，RFC3339 格式|
|ext\_info|[MessageExtInfo](#schema-messageextinfo)|扩展信息。ref\_idx: 引用消息索引 扩展信息|
|remain\_msg\_len|integer|流式消息剩余长度（字符数）|

**MessageExtInfo**

|名称|类型|描述|
|---|---|---|
|ref\_idx|string|引用消息索引。对应消息时间ext里的msg\_idx与ref\_msg\_idx|

## [#](#响应示例) 响应示例

**首片响应（返回 stream\_msg\_id）**

```json
{
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "timestamp": "2026-07-21T10:00:00+08:00",
  "ext_info": {
    "ref_idx": "REFIDX_xxxxxxxxxxxxxxx=="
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

**续片/结束片响应**

```json
{
  "id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "timestamp": "2026-07-21T10:00:01+08:00",
  "ext_info": {
    "ref_idx": "REFIDX_xxxxxxxxxxxxxxx=="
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

### [#](#错误码) 错误码

|错误码|描述|排查建议|
|---|---|---|
|40007|已下发内容前缀不可修改|请保持已下发内容前缀一致|
|50001|服务内部错误|请稍后重试|
|50002|频率限制|请降低调用频率|

← [发送单聊消息](/wiki/develop/api-v2/autogen/api/v2_users_user_openid_messages.post.html) [撤回单聊消息](/wiki/develop/api-v2/autogen/api/v2_users_user_openid_messages_message_id.delete.html) →

手机QQ扫码
![开发者社区](https://guild-1251316161.cos.ap-guangzhou.myqcloud.com/miniapp/icons/qq_guild_developer_doc.png)

加入官方频道开发者社区