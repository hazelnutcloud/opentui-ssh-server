import { spawn } from "bun-pty";
import { Server, type ServerChannel, type Session } from "ssh2";

type PseudoTtyInfo = {
  term: string;
  cols: number;
  rows: number;
};

const [HOST_KEY_RSA, HOST_KEY_ECDSA] = await Promise.all([
  Bun.file("./ssh_host_rsa_key").text(),
  Bun.file("./ssh_host_ecdsa_key").text(),
]);

const server = new Server(
  {
    hostKeys: [HOST_KEY_RSA, HOST_KEY_ECDSA],
  },
  (client) => {
    console.log("Client connected!");

    client.on("authentication", (ctx) => {
      // Simple authentication - you can implement proper auth here
      if (ctx.method === "password") {
        // For demo purposes, accept any password
        // In production, implement proper authentication
        ctx.accept();
      } else if (ctx.method === "publickey") {
        // You can implement public key authentication here
        ctx.accept();
      } else {
        ctx.reject();
      }
    });

    client.on("ready", () => {
      console.log("Client authenticated!");

      client.on("session", (accept) => {
        const session = accept();

        let ptyInfo: PseudoTtyInfo | undefined;

        session.once("shell", (accept, reject) => {
          const stream = accept();

          if (!ptyInfo) return reject();

          launchTuiApp({
            session,
            stream,
            ptyInfo,
          });
        });

        session.once("pty", (accept, _, info) => {
          ptyInfo = info as never;
          accept();
        });
      });
    });

    client.on("end", () => {
      console.log("Client disconnected");
    });
  },
);

function launchTuiApp({
  session,
  stream,
  ptyInfo,
}: {
  stream: ServerChannel;
  session: Session;
  ptyInfo: PseudoTtyInfo;
}) {
  const proc = spawn("bun", ["run", "src/app.tsx"], {
    cols: ptyInfo.cols,
    rows: ptyInfo.rows,
    env: process.env as Record<string, string>,
    name: "xterm-256color",
  });

  proc.onData((data) => {
    stream.write(data);
  });

  stream.addListener("data", (data) => {
    proc.write(data);
  });

  proc.onExit(() => {
    stream.end();
  });

  stream.on("end", () => {
    proc.kill();
  });

  session.on("window-change", (_a, _r, info) => {
    proc.resize(info.cols, info.rows);
  });
}

server.listen(2222, "0.0.0.0", () => {
  console.log("SSH server listening on port 2222");
});

// Handle graceful shutdown
process.on("SIGINT", () => {
  console.log("Shutting down SSH server...");
  server.close(() => {
    process.exit(0);
  });
});
