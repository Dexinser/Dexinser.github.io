/*
 * @Author: Pengfei Xu
 * @Date: 2023-12-04 14:17:09
 * @LastEditors: Pengfei Xu
 * @LastEditTime: 2023-12-04 14:27:23
 * @Description: react router defined
 */
// router.jsx
import React from 'react';
import { Routes, Route } from 'react-router-dom';

const router = () => {
  return (
    <Routes>
      <Route path="/" element={<h2>React Home</h2>} />
      <Route path="/test" element={<h2>React About</h2>} />
    </Routes>
  );
};

export default router;
