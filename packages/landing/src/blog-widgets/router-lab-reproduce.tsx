import { SiteCodeTabs, SiteCopyButton } from "@prismshadow/penguin-ui/site";
import { CodeCard } from "../components/code-card";
import { S, zh } from "../lib/strings";

const clone = `git clone --depth 1 --branch router-lab-manual-v1.3 \\
  https://github.com/Prism-Shadow/penguin-harness-llm-dev
cd penguin-harness-llm-dev`;

export function RouterLabReproduce() {
  const isZh = S === zh;
  const options = [
    {
      title: isZh ? "CPU 复算" : "CPU replay",
      description: isZh
        ? "用保存的预测和作答记录重新生成结果表。无需显卡，也不会调用答题模型。"
        : "Rebuild the tables from saved predictions and answers. This requires no GPU or model calls.",
      code: "bash router-lab/scripts/reproduce_tables.sh",
    },
    {
      title: isZh ? "GPU 重训" : "GPU retrain",
      description: isZh
        ? "在 Linux 上为 Docker 配置 NVIDIA 运行时。将 GPU=0 中的 0 换成空闲显卡的编号。脚本训练 3 轮，再评估全部 300 道测试题。"
        : "Use Docker with the NVIDIA runtime on Linux. Set GPU to a free device index. The script trains for 3 epochs and evaluates all 300 test questions.",
      code: `docker build -t llamafactory:router-lab router-lab/docker
GPU=0 bash router-lab/scripts/reproduce_train.sh \\
  router-lab/configs/train/sweep/s-lora16.yaml`,
    },
    {
      title: isZh ? "CLI 快测" : "CLI test",
      description: isZh
        ? "按手册路径 B 在 GPU 服务器上启动 penguin server，配置模型，给 Agent lf 安装 LlamaFactory 插件。打开对话后粘贴下方请求。Agent 调用模型可能产生费用。"
        : "Follow path B in the manual on a GPU server. Start penguin server, configure a model and install the LlamaFactory plugin on agent lf. Open a chat and send the request below. Agent model calls may incur charges.",
      code: "penguin chat --agent-id lf --workspace .",
      prompt: isZh
        ? "用 use-llamafactory 读取 router-lab/configs/train/sweep/s-lora16.yaml，在空闲 GPU 上训练 30 步，每 15 步验证并保存。用 TEST_SET=router_test_50 运行 router-lab/scripts/04_evaluate.sh，传入原配方和这次训练的输出目录。把结果和参考模型在同一批 50 道题上的表现并排列出。"
        : "Read router-lab/configs/train/sweep/s-lora16.yaml with the use-llamafactory skill. Train on a free GPU for 30 steps. Validate and save every 15 steps. Run router-lab/scripts/04_evaluate.sh with TEST_SET=router_test_50, passing the original recipe and this run's output directory. Compare with the reference model on the same 50 questions.",
    },
  ];
  return (
    <div className="mx-auto max-w-[600px] text-sm text-gray-900 dark:text-gray-100 [&_pre]:m-0! [&_pre]:border-0! [&_.site-code-card-line]:whitespace-pre-wrap [&_.site-code-card-line]:wrap-anywhere">
      <CodeCard code={clone} label={isZh ? "下载实验代码" : "Get the code"} />
      <SiteCodeTabs labels={options.map(({ title }) => title)}>
        {options.map(({ title, description, code, prompt }) => (
          <div key={title} className="p-3">
            <div className="mb-3 leading-relaxed">{description}</div>
            <CodeCard code={code} label="bash" />
            {prompt && (
              <div className="mt-3">
                <div className="mb-2 flex items-center justify-between font-semibold">
                  {isZh ? "发给 Agent" : "Message to the agent"}
                  <SiteCopyButton text={prompt} label={S.copy.copy} announcement={S.copy.copied} />
                </div>
                <div className="leading-relaxed wrap-anywhere">{prompt}</div>
              </div>
            )}
          </div>
        ))}
      </SiteCodeTabs>
    </div>
  );
}
