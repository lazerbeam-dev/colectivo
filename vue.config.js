const { defineConfig } = require('@vue/cli-service')
module.exports = defineConfig({
  transpileDependencies: true,
  // the website serves the map at lasrutas.app/map/ (PUBLIC_PATH=/map/); apps and dev use /
  publicPath: process.env.PUBLIC_PATH || '/',
  devServer: {
    port: 8080    }
})
