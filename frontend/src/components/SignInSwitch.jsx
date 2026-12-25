import { Link } from 'react-router-dom';
import { Building2, UserRound } from 'lucide-react';

/** One sign-in screen, two account types. */
export default function SignInSwitch({ active }) {
  const options = [
    { id: 'seeker', to: '/login', label: 'Job seeker', Icon: UserRound },
    { id: 'recruiter', to: '/employer/login', label: 'Recruiter', Icon: Building2 },
  ];
  return <nav className="signin-switch" aria-label="Choose account type">
    {options.map(({ id, to, label, Icon }) => <Link key={id} to={to} replace className={id === active ? 'active' : ''} aria-current={id === active ? 'page' : undefined}><Icon size={15} aria-hidden="true" />{label}</Link>)}
  </nav>;
}
