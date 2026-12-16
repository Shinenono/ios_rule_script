# 微博每日签到与积分 · Surge

适用于微博主 App「我」里的签到与积分任务中心，单账号使用。使用 Surge 原生脚本 API，无须 BoxJS、MagicJS 或服务器。

每天按设备本地时间 08:15 执行签到与任务，20:15 再检查任务和可领取积分。每日记录按北京时间重置。已完成 23 项离线模拟测试，尚未经过真实微博账号验证，实际进度和积分到账以微博显示为准。

**用链接安装**

在 Surge 的「模块 → 安装新模块」中，分别粘贴以下两个地址并启用。脚本会从本仓库下载。

日常运行模块

```text
https://raw.githubusercontent.com/Shinenono/ios_rule_script/master/script/weibo_daily/WeiboDaily.sgmodule
```

临时绑定模块

```text
https://raw.githubusercontent.com/Shinenono/ios_rule_script/master/script/weibo_daily/WeiboBind.sgmodule
```

1. 开启 Surge 的脚本功能、网络接管和通知。首次绑定需要开启 MitM，并安装和信任自己生成的 Surge 证书。临时模块只追加 `m.weibo.cn`。
2. 在微博 App 登录自己的账号，在 Surge「脚本」中长按运行「微博开始绑定」。
3. 3 分钟内打开微博「我 → 签到 / 任务中心」。如果页面已打开，请退出该页面再进入。也可使用首页右上角的签到入口。
4. 收到“登录状态已保存”通知后，关闭「微博 · 临时绑定」模块。若其他模块不需要 HTTPS 解密，也可关闭 MitM 总开关。
5. 长按运行「微博签到与任务」，回到微博核对签到天数及「任务中心 → 明细」。保存登录状态本身不代表签到已成功。

如果已经安装本地版，请先关闭旧的两个模块，再启用在线版，避免同名脚本重复。本地版和在线版使用相同的脚本存储键，已保存的绑定可以继续使用。

**功能范围**

| 功能 | 行为 |
| --- | --- |
| 每日签到 | 验证登录后签到，跳过当天已经确认成功的签到 |
| 浏览任务 | 根据列表尝试访问热搜、热门微博及可识别的微博站内页面，每轮最多 3 个 |
| 任务复查 | 访问后重读任务进度，未记账时显示“微博尚未确认完成” |
| 积分领取 | 对可识别的任务编号和领取状态，每轮最多尝试 5 项 |
| 查看状态 | 长按运行「微博查看状态」，无需联网 |
| 清除绑定 | 长按运行「微博清除绑定」，删除本脚本的本机会话及记录 |

本版不包含超话、会员中心和微博钱包签到。点赞、评论、转发、关注、邀请、答题、广告及计时观看任务需要在 App 内完成。手动完成后，可再次运行脚本尝试领取能识别的积分。通知中的积分数是签到时的快照。

**修改设置**

日常模块的 `visit` 控制浏览任务，`claim` 控制领取积分。`1` 开启，`0` 关闭。两项均设为 `0` 时只签到。

默认定时是 `15 8,20 * * *`。需要改变时间时，可编辑模块中的 `cronexp`。例如 `0 9 * * *` 表示每天 9 点运行。

登录过期、需要验证或受限时会暂停。先到微博确认登录或完成验证，再重新绑定。网络超时会保留已经确认的结果，下次继续检查。Surge 未运行或 iOS 休眠时可能漏跑，可以手动运行。

切换微博账号不会自动替换绑定。换号时先清除绑定，再按首次绑定流程操作。只关闭模块不会清除已保存的登录状态。

**下载与排错**

- [本地安装包 WeiboDaily-Surge.zip](WeiboDaily-Surge.zip)
- [本地安装及排错说明 PDF](docs/微博签到使用说明.pdf)
- [脚本源码](WeiboDaily.js)

PDF 第一页介绍本地文件安装。使用上面的在线链接安装后，可从 PDF 第二页开始查看绑定步骤。没有保存通知时，检查 3 分钟窗口、MitM 和脚本开关。部分去广告模块会隐藏签到入口或拦截任务请求，可暂时关闭相关模块后重新进入任务中心。

**数据与测试**

Cookie 和验证参数仅保存在 Surge 脚本存储中，不包含在仓库文件内。执行时只向 `https://m.weibo.cn` 发送请求，不跟随重定向，不向第三方推送。脚本存储并非加密保险箱，请只使用可信的脚本，勿分享抓包记录或账号会话。

在本目录运行离线测试，需要 Node.js 20 或更新版本。

```sh
node --test tests/surge.test.cjs
```

测试全部使用模拟登录状态和响应，不访问微博。模块使用的非公开业务接口可能随 App 版本、账号或活动变化。

参考资料包括 [Surge 模块](https://manual.nssurge.com/profile/module.html)、[定时脚本](https://manual.nssurge.com/scripting/cron.html)、[脚本 API](https://manual.nssurge.com/scripting/api.html)、[MitM](https://manual.nssurge.com/http/mitm.html)、[Apple 证书信任说明](https://support.apple.com/zh-cn/102390)和[微博签到帮助](https://kefu.weibo.com/faqdetail?id=21040)。接口资料参考 [WeiboTask](https://github.com/happy888888/WeiboTask/blob/master/src/WeiboClient/api.go) 与 [ONE](https://github.com/Zz1xuan/ONE/blob/main/Task/WeiBo/weibo_sign.js)。
