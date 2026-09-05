import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import RegionsView from './pages/RegionsView';
import CountriesView from './pages/CountriesView';
import SeriesListView from './pages/SeriesListView';
import MedicineDetail from './pages/MedicineDetail';
import SeriesDataView from './pages/SeriesDataView';
import SystemLogic from './pages/SystemLogic';
import './App.css';

function App() {
  return (
    <Router>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<RegionsView />} />
          <Route path="/region/:region" element={<CountriesView />} />
          <Route path="/country/:country" element={<SeriesListView />} />
          <Route path="/series/:series_id" element={<MedicineDetail />} />
          <Route path="/series/:series_id/data" element={<SeriesDataView />} />
          <Route path="/system-logic" element={<SystemLogic />} />
        </Route>
      </Routes>
    </Router>
  );
}

export default App;