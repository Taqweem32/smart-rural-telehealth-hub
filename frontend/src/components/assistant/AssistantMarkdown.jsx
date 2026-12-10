import PropTypes from "prop-types";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Renders an AI reply as Markdown (lists, tables, code). Raw HTML in the
// reply is not rendered, and links open in a new tab without the referrer.
const components = {
  a: ({ href, children }) => (
    <a href={href} rel="noopener noreferrer" target="_blank">
      {children}
    </a>
  ),
  table: ({ children }) => (
    <div className="assistant-table">
      <table>{children}</table>
    </div>
  ),
};

components.a.propTypes = { href: PropTypes.string, children: PropTypes.node };
components.table.propTypes = { children: PropTypes.node };

const AssistantMarkdown = ({ text }) => (
  <div className="assistant-markdown" dir="auto">
    <ReactMarkdown components={components} remarkPlugins={[remarkGfm]} skipHtml>
      {text}
    </ReactMarkdown>
  </div>
);

AssistantMarkdown.propTypes = { text: PropTypes.string.isRequired };

export default AssistantMarkdown;
