/*
 * @Author: Pengfei Xu
 * @Date: 2023-12-04 10:29:01
 * @LastEditors: Pengfei Xu
 * @LastEditTime: 2023-12-04 10:33:39
 * @Description: Vue router defined
 */
import Home from './components/vueComp/Home.vue';
import About from './components/vueComp/About.vue';
const routes = [
  {
    path: '/',
    component: Home,
  },
  {
    path: '/about',
    component: About,
  },
  // 添加其他路由配置
];
export default routes;