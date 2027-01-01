/**
 * The knowledge base: what was read out of a company's files, page by page. All of it is sample
 * text of no company's. A page keeps the name of its file; a paragraph is a list of sentences, since
 * an answer is made of sentences and leads back to them.
 */

export interface Part {
  head: string;
  /** One paragraph each; `steps` are numbered. */
  text: readonly string[];
  steps?: readonly string[];
}
export interface Doc {
  id: string;
  title: string;
  /** The file it was read from. */
  file: string;
  lead: string;
  parts: readonly Part[];
}
export interface Base {
  groups: readonly { title: string; docs: readonly Doc[] }[];
  /** Questions to start with; the first is the one that is open at the beginning. */
  questions: readonly string[];
}

const zh: Base = {
  questions: ["出差住宿怎么报销？", "病假需要什么证明？", "新同事第一天做什么？", "电脑坏了找谁？"],
  groups: [
    {
      title: "人事",
      docs: [
        {
          id: "leave",
          title: "请假流程",
          file: "请假制度.pdf",
          lead: "适用于全体员工的年假、事假和病假。",
          parts: [
            {
              head: "提出申请",
              text: [
                "请假需提前在人事系统提交申请，由直属主管审批。",
                "连续请假超过三天的，还需部门负责人确认。",
              ],
            },
            {
              head: "病假",
              text: ["病假可当天补交申请。", "返岗后三个工作日内，需上传医院出具的病假证明。"],
            },
            {
              head: "工作交接",
              text: ["请假前请将进行中的事项写入交接单，并指定一位同事代为跟进。"],
            },
          ],
        },
        {
          id: "start",
          title: "入职指南",
          file: "新员工手册.docx",
          lead: "新同事第一周的安排。",
          parts: [
            {
              head: "第一天",
              text: ["新同事第一天先到前台领取门禁卡和电脑，再与直属主管见面。"],
              steps: ["激活公司账号并设置两步验证", "加入部门群组和日历", "阅读信息安全须知并签字"],
            },
            {
              head: "第一周",
              text: [
                "主管会安排一位同事作为入职伙伴，日常问题可以直接找他。",
                "第一周结束前，与主管确认试用期目标。",
              ],
            },
          ],
        },
        {
          id: "hours",
          title: "考勤与远程",
          file: "考勤说明.docx",
          lead: "工作时间、打卡和远程办公。",
          parts: [
            {
              head: "工作时间",
              text: ["公司实行弹性上下班，核心时段为上午十点到下午四点。"],
            },
            {
              head: "远程办公",
              text: [
                "远程办公需提前一天告知主管，并在日历中标注。",
                "远程期间请保持通讯工具在线。",
              ],
            },
          ],
        },
      ],
    },
    {
      title: "财务",
      docs: [
        {
          id: "travel",
          title: "差旅报销",
          file: "差旅制度.docx",
          lead: "从出差申请到费用入账的完整流程。",
          parts: [
            {
              head: "出差前",
              text: [
                "出差需先提交出差申请，审批通过后再预订行程。",
                "机票和火车票由行政统一预订，个人无需垫付。",
              ],
            },
            {
              head: "住宿",
              text: [
                "出差住宿凭酒店发票和入住明细报销。",
                "返回后十个工作日内提交报销单，由直属主管审批后转财务。",
                "超出住宿标准的部分需附书面说明。",
              ],
            },
            {
              head: "市内交通",
              text: ["市内交通优先选择公共交通，凭行程单报销。"],
            },
            {
              head: "到账时间",
              text: ["财务每周四统一打款，周三中午前审核通过的报销单当周到账。"],
            },
          ],
        },
        {
          id: "invoice",
          title: "发票要求",
          file: "发票须知.pdf",
          lead: "什么样的发票可以报销。",
          parts: [
            {
              head: "抬头",
              text: ["发票抬头须为公司全称，并填写税号。"],
            },
            {
              head: "电子发票",
              text: ["电子发票请上传原始文件，截图和照片不予受理。", "同一张发票不能重复报销。"],
            },
          ],
        },
        {
          id: "buy",
          title: "采购流程",
          file: "采购管理办法.docx",
          lead: "办公用品和服务的采购。",
          parts: [
            {
              head: "发起采购",
              text: [
                "采购需在审批系统提交申请，写明用途、数量和预算。",
                "直属主管审批后，由财务复核预算。",
              ],
            },
            {
              head: "验收",
              text: ["到货后由申请人验收，并在三天内上传验收单。"],
            },
          ],
        },
      ],
    },
    {
      title: "行政与 IT",
      docs: [
        {
          id: "gear",
          title: "办公设备",
          file: "设备清单.xlsx",
          lead: "领用、维修和归还。",
          parts: [
            {
              head: "领用",
              text: ["电脑和显示器在服务台登记后领用。"],
            },
            {
              head: "故障与维修",
              text: [
                "电脑损坏或出现故障，请在服务台提交维修单，由 IT 同事处理。",
                "维修期间可借用备用电脑。",
              ],
            },
          ],
        },
        {
          id: "account",
          title: "账号与权限",
          file: "信息安全须知.pdf",
          lead: "账号、密码和数据访问。",
          parts: [
            {
              head: "密码",
              text: ["忘记密码可在登录页自助重置，重置链接会发送到绑定的手机。"],
            },
            {
              head: "申请权限",
              text: ["访问客户数据需由数据负责人批准，权限到期后自动收回。"],
            },
          ],
        },
        {
          id: "room",
          title: "会议室",
          file: "办公区指南.pptx",
          lead: "预订和使用。",
          parts: [
            {
              head: "预订",
              text: ["会议室在日历中预订，开始后十分钟无人签到会自动释放。"],
            },
            {
              head: "访客",
              text: ["访客到访前，请在前台系统登记姓名和到访时间。"],
            },
          ],
        },
      ],
    },
  ],
};

const en: Base = {
  questions: [
    "How do I expense a hotel?",
    "Do I need a doctor's note?",
    "What happens on day one?",
    "Who fixes a broken laptop?",
  ],
  groups: [
    {
      title: "People",
      docs: [
        {
          id: "leave",
          title: "Time off",
          file: "Time off policy.pdf",
          lead: "Vacation, personal days, and sick leave for everyone.",
          parts: [
            {
              head: "Request time off",
              text: [
                "Request time off in the HR system ahead of time; your manager approves it.",
                "Anything longer than three days in a row also needs your department head.",
              ],
            },
            {
              head: "Sick leave",
              text: [
                "You can file sick leave on the day itself.",
                "Upload a doctor's note within three business days of coming back.",
              ],
            },
            {
              head: "Handoff",
              text: [
                "Before you leave, list open work in a handoff note and name a teammate to cover it.",
              ],
            },
          ],
        },
        {
          id: "start",
          title: "Onboarding",
          file: "New hire handbook.docx",
          lead: "How the first week goes.",
          parts: [
            {
              head: "Day one",
              text: [
                "On day one, pick up your badge and laptop at the front desk, then meet your manager.",
              ],
              steps: [
                "Activate your account and turn on two-step verification",
                "Join your team's channel and calendar",
                "Read and sign the security guide",
              ],
            },
            {
              head: "Week one",
              text: [
                "Your manager pairs you with an onboarding buddy for everyday questions.",
                "By the end of the week, agree on your goals with your manager.",
              ],
            },
          ],
        },
        {
          id: "hours",
          title: "Hours and remote work",
          file: "Work hours.docx",
          lead: "Core hours and working from home.",
          parts: [
            {
              head: "Core hours",
              text: ["Hours are flexible; core hours run from 10 a.m. to 4 p.m."],
            },
            {
              head: "Remote days",
              text: [
                "Tell your manager a day ahead when you work remotely, and mark it on your calendar.",
                "Stay reachable in chat while you are remote.",
              ],
            },
          ],
        },
      ],
    },
    {
      title: "Finance",
      docs: [
        {
          id: "travel",
          title: "Travel and expenses",
          file: "Travel policy.docx",
          lead: "From the trip request to the refund in your account.",
          parts: [
            {
              head: "Before the trip",
              text: [
                "Get the trip approved before you book anything.",
                "The office team books flights and trains, so you don't pay up front.",
              ],
            },
            {
              head: "Hotels",
              text: [
                "To expense a hotel, keep the itemized receipt.",
                "File the expense report within ten business days of your return; your manager approves it, then finance.",
                "If the hotel was over the limit, add a short written reason.",
              ],
            },
            {
              head: "Getting around",
              text: ["Take public transit where you can, and keep the receipts."],
            },
            {
              head: "When you get paid",
              text: [
                "Finance pays every Thursday; reports approved by Wednesday noon go out that week.",
              ],
            },
          ],
        },
        {
          id: "invoice",
          title: "Receipts",
          file: "Receipt guide.pdf",
          lead: "What counts as a receipt.",
          parts: [
            {
              head: "What it has to show",
              text: ["A receipt shows the vendor, the date, each item, and the total."],
            },
            {
              head: "Digital receipts",
              text: [
                "Upload the original file; screenshots are not accepted.",
                "The same receipt can't be used twice.",
              ],
            },
          ],
        },
        {
          id: "buy",
          title: "Purchasing",
          file: "Purchasing policy.docx",
          lead: "Supplies and services.",
          parts: [
            {
              head: "Start a purchase",
              text: [
                "Submit a purchase request with the purpose, quantity, and budget.",
                "Your manager approves it, and finance checks the budget.",
              ],
            },
            {
              head: "On delivery",
              text: ["Check the delivery yourself and upload the packing slip within three days."],
            },
          ],
        },
      ],
    },
    {
      title: "Office and IT",
      docs: [
        {
          id: "gear",
          title: "Equipment",
          file: "Equipment list.xlsx",
          lead: "Pick up, repair, and return.",
          parts: [
            {
              head: "Pick up",
              text: ["Sign out laptops and monitors at the service desk."],
            },
            {
              head: "Repairs",
              text: [
                "For a broken laptop, file a repair ticket at the service desk and IT fixes it.",
                "You can borrow a spare laptop in the meantime.",
              ],
            },
          ],
        },
        {
          id: "account",
          title: "Accounts and access",
          file: "Security guide.pdf",
          lead: "Passwords and data access.",
          parts: [
            {
              head: "Passwords",
              text: [
                "Forgot your password? Reset it on the sign-in page; the link goes to your phone.",
              ],
            },
            {
              head: "Request access",
              text: ["The data owner approves access to customer data, and it expires on its own."],
            },
          ],
        },
        {
          id: "room",
          title: "Meeting rooms",
          file: "Office guide.pptx",
          lead: "Booking and visitors.",
          parts: [
            {
              head: "Booking",
              text: [
                "Book a room on the calendar; it is released if nobody checks in within ten minutes.",
              ],
            },
            {
              head: "Visitors",
              text: ["Register a visitor's name and arrival time at the front desk beforehand."],
            },
          ],
        },
      ],
    },
  ],
};

export const BASES = { zh, en };
