import { Link } from 'react-router-dom';
import theadalLogo from '../assets/theadal-logo.png';
import theadalGlobe from '../assets/theadal-globe.png';

export default function Brand({ dark = false, to = '/', className = '', onClick }) {
  return <Link to={to} className={`brand ${dark ? 'brand-light' : ''} ${className}`.trim()} onClick={onClick} aria-label="Theadal home">
    <span className="brand-logo-frame" aria-hidden="true">
      <img className="brand-logo-image" src={theadalLogo} alt="" />
      <img className="brand-logo-globe" src={theadalGlobe} alt="" />
    </span>
  </Link>;
}
