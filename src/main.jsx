// main.js
import { createApp } from 'vue';
import App from './App.vue';
import { createRouter, createWebHistory } from 'vue-router';

import routes from './router.js';

const router = createRouter({
  history: createWebHistory(),
  routes,
});
// 注册 Vue 组件
const app = createApp(App);
app.use(router);

// 挂载 Vue 应用
app.mount('#app');

// 渲染 React 组件
import React from 'react';
import { createRoot } from 'react-dom/client';
import ReactComponent from './components/ReactRootComp.jsx';
const rootContainer = document.getElementById('react-root');
const root = createRoot(rootContainer);
root.render(
  <ReactComponent />
);
