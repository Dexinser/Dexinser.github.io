// ReactRootComp.jsx
import React from 'react';
import { BrowserRouter as Router, Routes, Route, Link } from 'react-router-dom';
import RouterComp from '../router.jsx';
const ReactRootComp = () => {
  return (
    <Router>
      <div>
        <nav>
          <ul>
            <li>
              <Link to="/">Home</Link>
            </li>
            <li>
              <Link to="/test">About</Link>
            </li>
          </ul>
        </nav>

        <RouterComp />
      </div>
    </Router>
  );
};

export default ReactRootComp;
