import { SiteCodeTabs, SiteCopyButton } from "@prismshadow/penguin-ui/site";
import { CodeCard } from "../components/code-card";
import { S, zh } from "../lib/strings";

const repo = "https://github.com/Prism-Shadow/penguin-harness-llm-dev";
const tag = "router-lab-manual-v1.3";
const plugin = `${repo}/releases/download/use-llamafactory-v0.4.0/penguinharness-use-llamafactory-0.4.0.tgz`;
const clone = `git clone --depth 1 --branch ${tag} \\
  ${repo}
cd penguin-harness-llm-dev`;
const recipe = "router-lab/configs/train/sweep/s-lora16.yaml";
const evaluate = "router-lab/scripts/04_evaluate.sh";
const setupCli = `curl -fsSL https://penguin.ooo/install.sh | sh
penguin -v
penguin config model add --provider deepseek \\
  --model-id deepseek-flash --api-key "\${DEEPSEEK_API_KEY:?}" --set-default
penguin server`;
const chat = `penguin plugin install ${plugin}
penguin agent create --agent-id lf --name LlamaFactory \\
  --plugins use-llamafactory
${clone}
penguin chat --agent-id lf --workspace .`;
const retrain = `docker build -t llamafactory:router-lab router-lab/docker
GPU=0 bash router-lab/scripts/reproduce_train.sh \\
  ${recipe}`;

function AgentPrompt({ label, text }: { label: string; text: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-gray-800 dark:bg-gray-900">
      <div className="mb-1 flex items-center justify-between gap-2 font-medium [&_button]:shrink-0 [&_button]:whitespace-nowrap">
        {label}
        <SiteCopyButton text={text} label={S.copy.copy} announcement={S.copy.copied} />
      </div>
      <div className="wrap-anywhere">{text}</div>
    </div>
  );
}

function Workbench() {
  const isZh = S === zh;
  return (
    <div className="space-y-3 p-4">
      <div>
        {isZh
          ? "在「新建训练」中粘贴第一条指令，把 GPU 0 换成空闲显卡的编号。"
          : "Paste the first request in New training. Replace GPU 0 with an available GPU."}
      </div>
      <AgentPrompt
        label={isZh ? "准备训练" : "Prepare the run"}
        text={
          isZh
            ? `从 ${repo} 的 ${tag} 标签导入 router-lab/data/llamafactory 下的 router_train.json 和 router_val.json。按 ${recipe} 对 Qwen3.5-0.8B 做 LoRA 微调，训练 3 轮，每 25 步验证并保存。只用 GPU 0，任务名 router-lora-1。先给我配置清单。`
            : `Import router_train.json and router_val.json from router-lab/data/llamafactory at tag ${tag} of ${repo}. Use ${recipe} to fine-tune Qwen3.5-0.8B with LoRA for 3 epochs. Validate and save every 25 steps. Use GPU 0 only. Name the run router-lora-1 and show me the configuration first.`
        }
      />
      <div>
        {isZh
          ? "训练完成后，在空目录中打开新对话。评估脚本只保留选中的检查点，需要保留其他检查点时请先备份。"
          : "When training finishes, open a new chat in an empty directory. The script keeps only the selected checkpoint. Back up the others first if needed."}
      </div>
      <AgentPrompt
        label={isZh ? "评估 300 道题" : "Evaluate the run"}
        text={
          isZh
            ? `克隆 ${repo}，检出 ${tag}。在仓库根目录设置 TEST_SET=router_test，用训练时的显卡运行 ${evaluate}，传入 ${recipe} 和 router-lora-1 的输出目录。对照 s-lora16，列出检查点、阈值、准确率、费用、节省率和 AUC，并给出 report.json 路径。`
            : `Clone ${repo} and check out ${tag}. From the repository root, run ${evaluate} on the training GPU with TEST_SET=router_test. Pass ${recipe} and the output directory of router-lora-1. Compare the checkpoint, threshold, accuracy, cost, savings and AUC with s-lora16 and show the path to report.json.`
        }
      />
    </div>
  );
}

function CommandLine() {
  const isZh = S === zh;
  return (
    <div className="space-y-3 p-4">
      <div>
        {isZh
          ? "1. 在 GPU 服务器上打开两个终端。以 DeepSeek 为例，在第一个终端设置 DEEPSEEK_API_KEY 环境变量后执行以下命令，保持服务运行。Agent 调用模型可能产生费用。"
          : "1. Open two terminals on the GPU server. For this DeepSeek example, set DEEPSEEK_API_KEY in the first shell. Run these commands and leave the server running. Agent calls may incur API charges."}
      </div>
      <CodeCard label={isZh ? "终端 1" : "Terminal 1"} code={setupCli} />
      <div>
        {isZh
          ? "2. 在第二个终端安装插件、创建 Agent，下载实验代码并开始对话。"
          : "2. In the second terminal, install the plugin, create an agent, get the code and open a chat."}
      </div>
      <CodeCard label={isZh ? "终端 2" : "Terminal 2"} code={chat} />
      <div>
        {isZh
          ? "3. 先发训练请求，结束后在同一对话中评估。若已退出，用 penguin chat --resume 加上会话 ID 继续。"
          : "3. Train first, then evaluate in the same chat. To reopen it, run penguin chat --resume followed by the session ID."}
      </div>
      <AgentPrompt
        label={isZh ? "训练 30 步" : "Train for 30 steps"}
        text={
          isZh
            ? `用 use-llamafactory 按 ${recipe} 在空闲 GPU 上训练 30 步，每 15 步验证并保存。任务名 s-lora16-smoke。训练结束后报告验证损失和输出目录。`
            : `Use the use-llamafactory skill and ${recipe} to train on a free GPU for 30 steps. Validate and save every 15 steps. Name the run s-lora16-smoke. Report validation losses and the output directory when done.`
        }
      />
      <AgentPrompt
        label={isZh ? "评估 50 题" : "Evaluate 50 questions"}
        text={
          isZh
            ? `在同一张 GPU 上设置 TEST_SET=router_test_50 运行 ${evaluate}，传入 ${recipe} 和刚才训练的输出目录。与 s-lora16 在同一批 50 题上比较准确率、费用和节省率。`
            : `On the same GPU, run ${evaluate} with TEST_SET=router_test_50, passing ${recipe} and the last run's output directory. Compare accuracy, cost and savings with s-lora16 on those same 50 questions.`
        }
      />
    </div>
  );
}

function ScriptRun({ gpu }: { gpu: boolean }) {
  const isZh = S === zh;
  return (
    <div className="space-y-3 p-4">
      <div>
        {gpu
          ? isZh
            ? "安装 uv，确认 Docker 可以访问显卡。把 GPU=0 中的 0 换成空闲显卡的编号。脚本训练 3 轮，评估 300 道题，报告保存在 router-lab/work/s-lora16/report.json。"
            : "Install uv and check GPU access in Docker. Set GPU to a free device index. After 3 epochs and 300 test questions, read router-lab/work/s-lora16/report.json."
          : isZh
            ? "安装 uv，用仓库里保存的分数和作答记录复算。无需显卡或 API Key。打开 router-lab/results/main.md，找到 s-lora16 这一行，与下文对照。"
            : "Install uv and replay saved predictions and answers. No GPU or API key is required. Compare the s-lora16 row in router-lab/results/main.md with the results below."}
      </div>
      <CodeCard code={clone} label={isZh ? "下载实验代码" : "Get the code"} />
      <CodeCard code={gpu ? retrain : "bash router-lab/scripts/reproduce_tables.sh"} label="bash" />
    </div>
  );
}

export function RouterLabReproduce() {
  const isZh = S === zh;
  return (
    <div className="mx-auto max-w-[640px] text-sm leading-relaxed wrap-anywhere text-gray-900 dark:text-gray-100 max-sm:[&_.site-code-tabs-strip_button]:px-1! max-sm:[&_.site-code-tabs-strip_button]:text-xs! [&_pre]:m-0! [&_pre]:border-0! [&_.site-code-card-line]:whitespace-pre-wrap [&_.site-code-card-line]:wrap-anywhere">
      <SiteCodeTabs
        labels={
          isZh
            ? ["工作台", "CLI 快测", "CPU 复算", "GPU 脚本"]
            : ["Desktop", "CLI test", "CPU replay", "GPU script"]
        }
      >
        <Workbench />
        <CommandLine />
        <ScriptRun gpu={false} />
        <ScriptRun gpu />
      </SiteCodeTabs>
      <details>
        <summary>
          {isZh
            ? "下载、显存或训练任务出错时怎么查"
            : "Troubleshooting downloads, memory and failed runs"}
        </summary>
        <div className="space-y-2">
          <div>
            {isZh
              ? "检查磁盘空间。应用约 0.35 GB，标准镜像约 9.4 GB，权重约 1.7 GB，代码和数据约 12 MB，评估环境约 340 MB。手册使用的 CUDA 12.8 镜像约 13.6 GB，解压约 38 GB。"
              : "Check free disk space. The app is about 0.35 GB, the standard image 9.4 GB, model weights 1.7 GB, code and data 12 MB and evaluation tools 340 MB. The CUDA 12.8 image in the manual is about 13.6 GB, or 38 GB unpacked."}
          </div>
          <div>
            {isZh
              ? "连接失败时，在训练机检查密钥和余额、SSH 登录、nvidia-smi 和 docker info。工作盘空间不足时，可从工作台右上角设置切换目录。"
              : "For connection problems, check the API key and balance, SSH login, nvidia-smi and docker info on the training host. Change the work directory in workbench settings if space is low."}
          </div>
          <div>
            {isZh
              ? "服务器无法访问 GitHub 时，可上传插件包和数据。下载模型超时时，可在启动 penguin server 前设置 HF_ENDPOINT=https://hf-mirror.com。桌面端可在训练机 ~/.env 中设置，再从机器管理重启服务。"
              : "If GitHub is unreachable, upload the plugin and data. For model download timeouts, configure HF_ENDPOINT before starting penguin server. For the desktop app, set it in ~/.env on the training host and restart the service from Machines."}
          </div>
          <div>
            {isZh
              ? "显存不足时，试把批大小改为 1、梯度累积改为 16。这样每次更新仍用 16 道题，单步显存占用更低。"
              : "If GPU memory runs out, try batch size 1 and 16 gradient accumulation steps. That reduces peak memory while retaining 16 examples per update."}
          </div>
        </div>
      </details>
    </div>
  );
}
