import { useEffect, useState } from "react";
import axios from "axios";

// Phase 7B. Whether online payment is offered, and by which provider
// (a test provider says so). Unknown until loaded: { available: false }.
const usePaymentOptions = (backendUrl) => {
  const [options, setOptions] = useState({ available: false, provider: null, loaded: false });
  useEffect(() => {
    let active = true;
    axios
      .get(backendUrl + "/api/payments/options")
      .then(({ data }) => {
        if (active && data?.success) {
          setOptions({ available: Boolean(data.available), provider: data.provider || null, loaded: true });
        }
      })
      .catch(() => active && setOptions({ available: false, provider: null, loaded: true }));
    return () => {
      active = false;
    };
  }, [backendUrl]);
  return options;
};

export default usePaymentOptions;
