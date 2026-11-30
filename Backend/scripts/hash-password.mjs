import bcrypt from "bcryptjs";

const stdin = process.stdin;
if (!stdin.isTTY || typeof stdin.setRawMode !== "function") {
  console.error("Ejecuta este comando en una terminal interactiva para no mostrar la contraseña.");
  process.exit(1);
}

process.stdout.write("Nueva contraseña (mínimo 12 caracteres; no se mostrará): ");
stdin.setEncoding("utf8");
stdin.setRawMode(true);
stdin.resume();
let password = "";

stdin.on("data", async (input) => {
  for (const char of input) {
    if (char === "\u0003") {
      process.stdout.write("\nCancelado.\n");
      process.exit(1);
    }
    if (char === "\r" || char === "\n") {
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
      if (password.length < 12) {
        console.error("La contraseña debe tener al menos 12 caracteres.");
        process.exit(1);
      }
      console.log(await bcrypt.hash(password, 12));
      password = "";
      process.exit(0);
    }
    if (char === "\u007f" || char === "\b") password = password.slice(0, -1);
    else if (char >= " ") password += char;
  }
});
