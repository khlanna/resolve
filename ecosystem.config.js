module.exports = {
  apps: [
    {
      name: 'resolve-app',
      script: 'npm',
      args: 'run start:prod',
      cwd: '/home/ec2-user/app',
      env: {
        NODE_ENV: 'production',
        PORT: '3000'
      },
      autorestart: true,
      watch: false,
      max_memory_restart: '300M'
    }
  ]
};
