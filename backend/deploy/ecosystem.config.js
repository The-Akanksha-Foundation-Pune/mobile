// pm2 definition for the shared EC2 box. Start with:  pm2 start deploy/ecosystem.config.js && pm2 save
module.exports = {
  apps: [
    {
      name: "event-app-api",
      cwd: __dirname + "/..",
      script: "src/server.js", // skips `npm start`'s prestart db push; the deploy script runs it explicitly
      instances: 1,
      exec_mode: "fork",
      max_memory_restart: "350M", // the box is tight on RAM; restart this app, not the neighbours
      env: { NODE_ENV: "production" }, // PORT and the rest come from backend/.env
    },
  ],
};
