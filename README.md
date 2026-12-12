# Conf Atlas · CCF 会议日历

[在线网站](https://shiftw041.github.io/CCF-Conf-Date/)按投稿、评审和开会三个阶段整理会议日程。

![会议日程首页](./display.png)

## 首页看什么

- **准备投稿**时，首页首先显示最近一轮全文截止、绝对时间和倒计时。截止日程可以只看全文或摘要，多轮投稿和不同 track 各自保留备注。
- **投稿以后**，选择 Rebuttal、评审通知、修订稿或终稿即可查看下一步。点击会议可看这一届的完整时间线，包括已过节点、原始时区和官网链接。
- **关注会场**时，直接查看正在开会和即将开会的列表。会期包含开幕日和闭幕日，分段举办的会议只在实际会期内显示为正在开会。

研究方向和 CCF 等级默认全选，两组均可单独全选或取消全选。例如只勾选 AI、SE 和等级 A、B，首页推荐、日程和月历就只显示这两个方向的 A 类和 B 类会议。截止月历中的圆点标记仍待到来的日期，点选带圆点的日期可查看当天节点。默认显示北京时间，可切换 UTC、AoE 或浏览器的本地时区。

## 日期从哪里来

GitHub Actions 每天从 [CCFDDL](https://github.com/ccfddl/ccf-deadlines) 同步会议、各轮摘要、全文、Rebuttal 截止和录用通知。会期尚待确定时，已知的投稿日期仍然可查。

上游未收录的节点按届次和投稿轮次维护在 [extra_dates.yml](./extra_dates.yml)，每条补充日程附会议官网来源。终稿和注册等补充日期的覆盖取决于已维护的会议。目前包含 [ISSTA 2027 研究论文](https://conf.researchr.org/dates/issta-2027) 和 [AAMAS 2027 主会论文](https://warwick.ac.uk/fac/sci/dcs/aamas2027/calls/call-for-main-track/) 的补充日程。只给出日期的节点按日显示，有明确时刻的截止按时区换算。CCFDDL 有时会采用日末及 AoE 作为默认值，具体要求以会议官网为准。

## 本地运行

在仓库目录执行 `python -m http.server 8000`，然后访问 [本地首页](http://localhost:8000/)。仓库内已包含可以直接浏览的数据。

刷新数据时执行以下命令。已有上游检出可直接传给 `--data-dir`。

```sh
python -m pip install -r requirements.txt
git clone --depth 1 https://github.com/ccfddl/ccf-deadlines.git ccf-deadlines-data
python process_data.py --data-dir ccf-deadlines-data/conference
```
