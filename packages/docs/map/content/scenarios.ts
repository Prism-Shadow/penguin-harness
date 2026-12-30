import type { MapEdge, MapNodeInput, Text, Walk } from "../src/types";

/**
 * Scenarios: ways through the product, as steps on screen. A step says what to do, by the words on
 * the buttons, and what is to be seen then. `packages/web/e2e/walks/<id>.mjs` takes the same steps,
 * one function each: change both. The numbers on the page come from scenario-results.json.
 */

interface Scenario extends Omit<Walk, "measured"> {
  id: string;
  title: Text;
  line: Text;
  /** Capabilities, without `capabilities/`. */
  route: string[];
}

const scenarios: Scenario[] = [
  {
    id: "self-improving-agent",
    title: { zh: "自我改进的 Agent", en: "An Agent that improves itself" },
    line: {
      zh: "你出题，它考试、改进、再考，分数更高。",
      en: "You write the test. It takes it, improves, and scores higher.",
    },
    needs: {
      zh: "已经接好一个模型：在「新建对话」里发一句话，有回复。",
      en: 'A model that works: a message sent in "New chat" gets an answer.',
    },
    steps: [
      {
        do: {
          zh: "点左侧栏的「智能体」，再点「手动创建」。「名称」填 小助手，「Agent id」填 helper，点「创建」。",
          en: 'Click "Agents" in the left sidebar, then "Create manually". Name: Helper. Agent id: helper. Click "Create".',
        },
        see: { zh: "打开了标题是「小助手」的页面。", en: 'A page with the title "Helper" opens.' },
      },
      {
        do: {
          zh: "点左侧栏的「应用中心」，打开「自进化工作台」，点「手动创建」。「标题」填 顾客回复，「目录名后缀」填 reply，「题目标题」填 写回复。",
          en: 'Click "App Center" in the left sidebar, open "Self-Evolution Workbench" and click "Create manually". Title: Customer replies. Directory suffix: reply. Case title: A reply.',
        },
        see: {
          zh: "「第 1 题」旁边写着 CASE-001-reply。",
          en: '"Case 1" has CASE-001-reply beside it.',
        },
      },
      {
        do: {
          zh: "「题干」填：顾客留言：耳机没有声音。写一句回复，存成 reply.txt。「评分细则」填：40 分：回复表示会帮忙。60 分：结尾署名是街角小店小雨。点「创建 Benchmark」。",
          en: 'Statement: "A customer writes: My headphones have no sound. Write a one-sentence reply and save it as reply.txt." Scoring rubric: "40 points: the reply offers help. 60 points: it is signed Maya, Corner Shop." Click "Create Benchmark".',
        },
        see: {
          zh: "打开了「顾客回复」的页面，写着「暂无评估记录」。",
          en: 'The page "Customer replies" opens and says "No evaluations yet".',
        },
      },
      {
        do: {
          zh: "点「使用」，选「评估」，「被测智能体」选「小助手」，点「开始」。",
          en: 'Click "Use", choose "Evaluate", pick "Helper" as "Tested agent" and click "Start".',
        },
        see: {
          zh: "「任务」下多了一行「评估」。",
          en: 'There is a line "Evaluate" under "Tasks".',
        },
      },
      {
        do: {
          zh: "过几分钟点「返回列表」，再点开「顾客回复」。「评估明细」里还没有分数，就等一会儿再来一次。",
          en: 'After some minutes, click "Back to list" and open "Customer replies" again. Repeat until there is a score under "Evaluations".',
        },
        see: {
          zh: "「评估明细」里有一行：小助手，v1，分数不到 100。",
          en: '"Evaluations" has one line: Helper, v1, with a score below 100.',
        },
      },
      {
        do: {
          zh: "点「使用」，选「优化」，「被测智能体」选「小助手」，「优化重点」填 回复顾客时，结尾都署名：街角小店小雨。点「开始」。",
          en: 'Click "Use", choose "Optimize", pick "Helper" as "Tested agent". Focus: "Sign every reply to a customer: Maya, Corner Shop." Click "Start".',
        },
        see: {
          zh: "「任务」下多了一行「优化」。",
          en: 'There is a line "Optimize" under "Tasks".',
        },
      },
      {
        do: {
          zh: "过几分钟点「返回列表」，再点开「顾客回复」。「评估明细」里还是一行，就等一会儿再来一次。",
          en: 'After some minutes, click "Back to list" and open "Customer replies" again. Repeat until there is a second line under "Evaluations".',
        },
        see: {
          zh: "「评估明细」最上面是新版本，分数比 v1 高。",
          en: 'The top line of "Evaluations" is a newer version with a higher score than v1.',
        },
      },
      {
        do: {
          zh: "点左侧栏的「智能体」，在「小助手」的卡片上点「新建对话」，发送「顾客留言：少发了一根线。写一句回复。」",
          en: 'Click "Agents" in the left sidebar, then "New chat" on the card of Helper. Send "A customer writes: The cable is missing. Write a one-sentence reply."',
        },
        see: {
          zh: "回复的署名是「街角小店小雨」。",
          en: 'The reply is signed "Maya, Corner Shop".',
        },
      },
    ],
    cleanUp: {
      zh: "「自进化工作台」里点「顾客回复」右边的垃圾桶，选「删除」。「智能体」里点「小助手」卡片上的垃圾桶，选「删除」。",
      en: 'In "Self-Evolution Workbench", click the bin beside "Customer replies", then "Delete". In "Agents", click the bin on the card of Helper, then "Delete".',
    },
    route: ["agent", "session", "cost", "agent", "chat"],
    test: "packages/web/e2e/journey-rsi.spec.mjs",
  },
  {
    id: "plugin-app",
    title: { zh: "一句话做出财务应用", en: "One sentence, one finance app" },
    line: {
      zh: "一句话做出记账应用，再一句话改它。",
      en: "One sentence makes a finance app. Another one changes it.",
    },
    needs: {
      zh: "用安装时的第一个账户登录。已经接好一个模型：在「新建对话」里发一句话，有回复。",
      en: 'Signed in with the first account of this installation. A model that works: a message sent in "New chat" gets an answer.',
    },
    steps: [
      {
        do: {
          zh: "点左侧栏的「新建对话」，再点输入框下面的「构建新应用」。",
          en: 'Click "New chat" in the left sidebar, then "Build New App" under the text box.',
        },
        see: {
          zh: "输入框里有一段写好的话，其中有「<输入你的想法>」。",
          en: 'The text box holds a prepared text with "<Enter your idea>" in it.',
        },
      },
      {
        do: {
          zh: "选中「<输入你的想法>」，换成「记账应用，叫小账本：填金额和说明，点收入或支出记一笔，显示本月收入、支出和结余。」，按 Enter，等它做完。",
          en: 'Select "<Enter your idea>" and type over it: "A finance app named Money Book: I fill in Amount and Note, then press Income or Expense. Show this month\'s income, expenses and balance." Press Enter. Wait until it is done.',
        },
        see: {
          zh: "Agent 回复：小账本做好了。",
          en: "The Agent answers that Money Book is ready.",
        },
      },
      {
        do: {
          zh: "点左侧栏的「应用中心」，打开「小账本」。",
          en: 'Click "App Center" in the left sidebar and open "Money Book".',
        },
        see: { zh: "收入、支出和结余都是 0。", en: "Income, expenses and balance are all 0." },
      },
      {
        do: {
          zh: "金额填 5000，说明填 工资，点「收入」。再填 1200 和 房租，点「支出」。",
          en: 'Amount: 5000. Note: Salary. Click "Income". Then 1200 and Rent, and click "Expense".',
        },
        see: {
          zh: "两笔都在，结余是 3800。",
          en: "Both entries are there, and the balance is 3800.",
        },
      },
      {
        do: {
          zh: "在左侧栏的「工作区」下点刚才那段对话，发送「给小账本加一个每月预算，设为 2000，并显示还剩多少。」，等它做完。",
          en: 'Under "Workspaces" in the left sidebar, click the same chat. Send "Add a monthly budget of 2000 to Money Book and show how much is left." and wait until it is done.',
        },
        see: { zh: "Agent 回复：加好了。", en: "The Agent answers that the budget is there." },
      },
      {
        do: {
          zh: "在左侧栏的「应用」下点「小账本」。",
          en: 'Under "Apps" in the left sidebar, click "Money Book".',
        },
        see: {
          zh: "预算还剩 800，工资和房租都还在。",
          en: "800 of the budget is left, and Salary and Rent are still there.",
        },
      },
    ],
    cleanUp: {
      zh: "在「应用中心」里右键点「小账本」，选「从应用中心移除」。",
      en: 'In the App Center, right-click "Money Book" and choose "Remove from the App Center".',
    },
    route: ["chat", "agent", "plugins", "app-center", "chat", "app-center"],
    test: "packages/web/e2e/journey-one-sentence-app.spec.mjs",
  },
  {
    id: "robots",
    title: { zh: "多模态机器人", en: "Multimodal robot" },
    line: {
      zh: "在飞书里看图、画图，还会主动找你。",
      en: "It sees pictures, draws, and writes to you first, all in Feishu.",
    },
    needs: {
      zh: "照 penguin.ooo/docs/remote-control 的「连接飞书」建好机器人，备好 App ID 和 App Secret。应用中心「模型库」的「默认模型设置」里选好「图像生成」。",
      en: 'A Feishu bot made as "Connect Feishu" on penguin.ooo/docs/remote-control says, with its App ID and App Secret at hand. App Center, Models, "Default model settings" has a model for "Image generation".',
    },
    steps: [
      {
        do: {
          zh: "点左侧栏的「新建对话」，输入「你是我的画图机器人，我会在飞书里找你。现在先打个招呼。」，点「发送」。",
          en: 'Click "New chat" in the left sidebar, type "You are my drawing robot. I will write to you from Feishu. Now just say hello." and click "Send".',
        },
        see: { zh: "Agent 回了你一句话。", en: "The Agent answers you." },
      },
      {
        do: {
          zh: "点对话右上角的「右侧栏」图标，选「远程控制」。在「飞书」下填 App ID 和 App Secret，点「保存」，再打开「启用连接」。",
          en: 'Click the "Right sidebar" icon at the top right of the chat and choose "Remote control". Under "Feishu", fill in App ID and App Secret, click "Save", then turn on "Enable connection".',
        },
        see: { zh: "「连接状态」写着「已连接」。", en: '"Connection status" says "Connected".' },
      },
      {
        do: {
          zh: "打开 penguin.ooo/practice/house.png，复制图片贴给飞书机器人，同一条里写「用图像生成模型，照着这张图画出夜晚的样子，把改动写进 note.md。回复里写上两个文件名。」",
          en: 'In Feishu, send the bot the picture penguin.ooo/practice/house.png and, in the same message: "Use the image model to draw this place at night, from my picture. Put what you changed in note.md. Name both files in your reply."',
        },
        see: {
          zh: "机器人在飞书里发来一张夜景图和文件 note.md。",
          en: "In Feishu, the bot sends a picture of the place at night and the file note.md.",
        },
      },
      {
        do: {
          zh: "回到 PenguinHarness，看刚才那段对话。",
          en: "Go back to PenguinHarness and look at the same chat.",
        },
        see: {
          zh: "你在飞书发的图和话都在，下面是 Agent 的回复。",
          en: "Your picture and words from Feishu are there, with the Agent's reply below them.",
        },
      },
      {
        do: {
          zh: "点右侧栏的「+」，选「定时任务」，「手动创建」。名称 daily-picture，周期 1d，Prompt「用图像生成模型画一张海上日出，回复里写上文件名。」，开始时间选三分钟后，点「完成」「创建」。",
          en: 'Right sidebar: "+", "Scheduled tasks", "Create manually". Name daily-picture, Period 1d, Prompt "Use the image model to draw a sunrise over the sea. Name the file in your reply.", Start at: three minutes from now. Click "Done", "Create".',
        },
        see: {
          zh: "列表里有 daily-picture，写着「每天」和你选的时间。",
          en: 'The list has daily-picture, with "Every day at" and the time you chose.',
        },
      },
      {
        do: { zh: "等四分钟，再看飞书。", en: "Wait four minutes, then look at Feishu." },
        see: {
          zh: "你没有说话，机器人自己发来了一张日出。",
          en: "You wrote nothing, and the bot has sent a sunrise by itself.",
        },
      },
    ],
    cleanUp: {
      zh: "点 daily-picture 右边的「更多操作」，选「删除」并确认。到右侧栏的「远程控制」标签页关掉「启用连接」。右键点左侧栏里的这段对话，选「归档」。",
      en: 'Click "More actions" beside daily-picture, choose "Delete" and confirm. In the tab "Remote control", turn off "Enable connection". Right-click the chat in the left sidebar and choose "Archive".',
    },
    route: ["chat", "world", "model", "multimodal", "world", "trigger"],
    test: "packages/web/e2e/journey-chat-robot.spec.mjs",
  },
  {
    id: "browser-operations",
    title: { zh: "浏览器自动化", en: "Browser automation" },
    line: {
      zh: "在你登录好的 Chrome 里，每天替你填表。",
      en: "It fills in a daily form for you, in the Chrome you are signed in with.",
    },
    needs: {
      zh: "用 Chrome 打开 PenguinHarness，并在同一个 Chrome 里装好应用商店的扩展 PenguinHarness Browser，固定到工具栏，还没有连接过服务器。",
      en: "PenguinHarness is open in Chrome. The same Chrome has the extension PenguinHarness Browser from the Chrome Web Store, pinned to the toolbar and not connected to PenguinHarness yet.",
    },
    steps: [
      {
        do: {
          zh: "点左侧栏最下面自己的名字，选「设置」。在左边的列表里往下找到「浏览器自动化」，点它，再点「连接你的 Chrome」。",
          en: 'Click your name at the bottom of the left sidebar, choose "Settings". Scroll down the list on the left to "Browser Automation", click it, and click "Connect your Chrome".',
        },
        see: {
          zh: "窗口里有「服务器地址」和「配对码」。",
          en: 'The window shows a "Server address" and a "Pairing code".',
        },
      },
      {
        do: {
          zh: "点 Chrome 工具栏上的 PenguinHarness Browser 图标，选「设置」，会打开一个新标签页。从 PenguinHarness 把「服务器地址」和「配对码」复制过去，点「连接」。",
          en: 'Click the PenguinHarness Browser icon in Chrome\'s toolbar and choose "Settings": a new tab opens. Copy the "Server address" and the "Pairing code" from PenguinHarness into it and click "Connect".',
        },
        see: {
          zh: "「已配对的服务器」下多了一行，写着「已连接」。",
          en: 'There is a line under "Paired servers", and it says "Connected".',
        },
      },
      {
        do: {
          zh: "新开一个标签页，打开练习商店 https://penguin.ooo/practice/shop/ ，用账号 keeper、密码 open-sesame 登录。",
          en: "In a new tab, open the practice shop, https://penguin.ooo/practice/shop/ , and sign in with the user keeper and the password open-sesame.",
        },
        see: { zh: "「今日订单」下有 3 笔订单。", en: '"Orders today" lists 3 orders.' },
      },
      {
        do: {
          zh: "回到 PenguinHarness，关掉设置，点「新建对话」，发送「用浏览器打开 https://penguin.ooo/practice/shop/ ，把今日订单的笔数和合计金额填进日报并提交。」",
          en: 'Go back to PenguinHarness, close Settings, click "New chat", type "Open https://penguin.ooo/practice/shop/ in the browser and submit the daily report with the number of today\'s orders and their total amount." and click "Send".',
        },
        see: {
          zh: "Agent 回复你，日报已经提交。",
          en: "The Agent answers that the daily report is filed.",
        },
      },
      {
        do: {
          zh: "回到练习商店的标签页，点「日报」。",
          en: 'Go back to the tab of the practice shop and click "Daily report".',
        },
        see: {
          zh: "「已提交的日报」下有一行，写着「3 笔订单，合计 100.00」。",
          en: 'Under "Reports filed" there is one line, with "3 orders, 100.00 in total".',
        },
      },
      {
        do: {
          zh: "在练习商店点「今日订单」，再点「加一笔订单」。",
          en: 'In the practice shop, click "Orders today", then "Add an order".',
        },
        see: { zh: "订单变成 4 笔。", en: "There are 4 orders now." },
      },
      {
        do: {
          zh: "回到那段对话，点右侧栏顶上的「+」，选「定时任务」，点「手动创建」。名称 daily-report，周期 1d，Prompt 贴上第 4 步那句话。开始时间选三分钟后，点「完成」，再点「创建」。",
          en: 'Back in the chat, click "+" at the top of the right sidebar, "Scheduled tasks", "Create manually". Name daily-report, Period 1d, Prompt: the sentence of step 4. In "Start at", pick three minutes from now and click "Done". Click "Create".',
        },
        see: {
          zh: "列表里有 daily-report，写着「每天」和你选的时间。",
          en: 'The list has daily-report, with "Every day at" and the time you chose.',
        },
      },
      {
        do: {
          zh: "等四分钟，再看练习商店的「日报」。",
          en: 'Wait four minutes, then look at "Daily report" in the practice shop.',
        },
        see: {
          zh: "多了一行，写着「4 笔订单，合计 160.00」，你什么都没做。",
          en: 'There is a second line, "4 orders, 160.00 in total", and you did nothing for it.',
        },
      },
    ],
    cleanUp: {
      zh: "练习商店点「清空并退出」。daily-report 右边点「更多操作」，选「删除」并确认。右键点左侧栏里的这段对话，选「归档」。「设置」的「浏览器自动化」里点「撤销」并确认。",
      en: 'In the shop, click "Sign out and clear". Beside daily-report, "More actions", "Delete", confirm. Right-click the chat in the left sidebar, "Archive". In Settings, "Browser Automation", click "Revoke" and confirm.',
    },
    route: ["browser", "chat", "browser", "trigger", "browser"],
    test: "packages/web/e2e/journey-web-operations.spec.mjs",
  },
  {
    id: "support-agent",
    title: { zh: "全自动搭成客服 Agent", en: "A support Agent that builds itself" },
    line: {
      zh: "一份资料、一句话，它自己出题，自己提高分数。",
      en: "One guide, one sentence. It writes its own test and raises its own score.",
    },
    needs: {
      zh: "把 penguin.ooo/practice/shop-guide.zh.md 存到电脑上。用安装时的第一个账户登录，已经接好一个模型。",
      en: "The file penguin.ooo/practice/shop-guide.md, saved on your computer. Signed in with the first account of this installation, with a model that works.",
    },
    steps: [
      {
        do: {
          zh: "点左侧栏的「新建对话」。点输入框左下角的「+」，选「上传文件」，选中 shop-guide.zh.md。",
          en: 'Click "New chat" in the left sidebar. Click "+" at the bottom left of the text box, choose "Upload file" and pick shop-guide.md.',
        },
        see: { zh: "输入框里有 shop-guide.zh.md。", en: "The text box shows shop-guide.md." },
      },
      {
        do: {
          zh: "发送「照这份文件做一个熟悉它的客服 Agent，再在自进化工作台里出一套 Benchmark：3 道难题，评分从严。两个都叫小店客服。先评一次分，再改进到 90 分，最多 3 轮，不用问我。」",
          en: 'Send "From this file, make a support Agent that knows it and, in the Self-Evolution Workbench, a Benchmark of 3 hard questions with strict rubrics. Name both Shop Helper. Score it, then improve it to 90 in 3 rounds at most. Ask me nothing."',
        },
        see: { zh: "Agent 开始工作。", en: "The Agent starts to work." },
      },
      {
        do: {
          zh: "过几分钟，在「应用中心」打开「自进化工作台」，往下找。还没有「小店客服」，就点左侧栏里「自进化工作台」右边的「×」，过一会儿再打开。",
          en: 'After some minutes, open "Self-Evolution Workbench" in the App Center and scroll down. If "Shop Helper" is not there yet, click "×" beside the app in the left sidebar and open it again later.',
        },
        see: { zh: "列表里有「小店客服」。", en: '"Shop Helper" is in the list.' },
      },
      {
        do: {
          zh: "点开「小店客服」。每过几分钟，点左侧栏里「自进化工作台」右边的「×」，重新打开它和「小店客服」，直到「评估明细」最上面一行到了 90 分。",
          en: 'Open "Shop Helper". Every few minutes, click "×" beside the app in the left sidebar, then open the app and "Shop Helper" again, until the top line under "Evaluations" scores 90 or more.',
        },
        see: {
          zh: "至少有两行，版本越新，分数越高。",
          en: "There are at least two lines, and each newer version scores higher.",
        },
      },
      {
        do: {
          zh: "点「评估明细」最上面一行的时间。",
          en: 'Click the time in the top line of "Evaluations".',
        },
        see: {
          zh: "小窗里 3 道题各有分数。",
          en: "A small window shows a score for each of the 3 questions.",
        },
      },
      {
        do: {
          zh: "刷新网页。点左侧栏的「智能体」，在「小店客服」的卡片上点「新建对话」，发送「音箱拆封用了 20 天，没有坏，还能退吗？」",
          en: 'Reload the page. Click "Agents" in the left sidebar, then "New chat" on the card of Shop Helper. Send "I opened the speaker and used it for 20 days. It works. Can I return it?"',
        },
        see: {
          zh: "它说不能退：拆封的商品 14 天内才能退。",
          en: "It says no: an opened product can be returned within 14 days.",
        },
      },
    ],
    cleanUp: {
      zh: "「自进化工作台」的列表里点「小店客服」右边的垃圾桶，选「删除」。「智能体」里点「小店客服」卡片上的垃圾桶，选「删除」。",
      en: 'In the list of "Self-Evolution Workbench", click the bin beside "Shop Helper", then "Delete". In "Agents", click the bin on the card of Shop Helper, then "Delete".',
    },
    route: ["chat", "agent", "session", "app-center", "cost", "agent", "chat"],
    test: "packages/web/e2e/journey-support-agent.spec.mjs",
  },
];

export const nodes: MapNodeInput[] = [
  {
    id: "scenarios",
    parent: null,
    kind: "region",
    title: { zh: "场景", en: "Scenarios" },
    line: {
      zh: "用产品走通的几件事，一步步写明。",
      en: "What the product is for, walked step by step.",
    },
    status: "shipped",
    weight: 1,
    stat: { label: { zh: "个场景", en: "scenarios" }, from: "count:scenarios" },
  },
  ...scenarios.map(({ id, title, line, route, ...walk }): MapNodeInput => ({
    id: `scenarios/${id}`,
    parent: "scenarios",
    kind: "scenario",
    title,
    line,
    status: "shipped",
    weight: 1,
    walk: { ...walk, route: route.map((name) => `capabilities/${name}`) },
  })),
];

export const edges: MapEdge[] = scenarios.flatMap(({ id, route }) =>
  [...new Set(route)].map((name) => ({
    from: `scenarios/${id}`,
    to: `capabilities/${name}`,
    kind: "uses" as const,
  })),
);
