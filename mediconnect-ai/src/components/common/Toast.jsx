import { RiCheckboxCircleLine, RiErrorWarningLine, RiInformationLine } from 'react-icons/ri';

const STYLE = {
  success: 'bg-green-50 border-green-200 text-green-700',
  error: 'bg-red-50 border-red-200 text-red-700',
  info: 'bg-blue-50 border-blue-200 text-blue-700',
};
const ICON = { success: RiCheckboxCircleLine, error: RiErrorWarningLine, info: RiInformationLine };

/** Pairs with useToast(): <Toast toast={toast} /> */
const Toast = ({ toast }) => {
  if (!toast) return null;
  const Icon = ICON[toast.type] || RiInformationLine;
  return (
    <div role="status" className={`fixed bottom-6 right-6 z-[60] flex max-w-sm items-start gap-2 px-4 py-3 rounded-lg shadow-md border text-sm font-medium ${STYLE[toast.type] || STYLE.info}`}>
      <Icon className="text-base flex-shrink-0 mt-0.5" />
      <span>{toast.message}</span>
    </div>
  );
};

export default Toast;
