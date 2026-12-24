export function labels(zh) {
  return zh
    ? {
        title: "Penguin · DSH 电脑操作",
        body: (app) =>
          `允许 Agent 在本次连接中打开、读取、截屏和操作「${app}」吗？\n\n仅在你刚刚要求操作这个应用时允许。授权持续到 DSH 断开连接。`,
        allow: "本次连接允许",
        deny: "拒绝",
      }
    : {
        title: "Penguin · DSH Computer Use",
        body: (app) =>
          `Allow the Agent to open, read, capture and control “${app}” for this connection?\n\nOnly approve an app you just asked to use. Access lasts until DSH disconnects.`,
        allow: "Allow for this connection",
        deny: "Deny",
      };
}
