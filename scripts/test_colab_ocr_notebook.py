import ast
import json
import pathlib
import unittest

NOTEBOOK = pathlib.Path(__file__).resolve().parent.parent / "docs" / "benchmarks" / "colab-ocr-benchmark.ipynb"


class ColabOcrNotebookTest(unittest.TestCase):
    def setUp(self) -> None:
        self.data = json.loads(NOTEBOOK.read_text(encoding="utf-8"))
        self.raw = NOTEBOOK.read_text(encoding="utf-8")

    def test_valid_nbformat_and_pinned_dependencies(self) -> None:
        self.assertEqual(self.data["nbformat"], 4)
        self.assertIn("paddlepaddle==3.3.1", self.raw)
        self.assertIn("paddleocr==3.4.1", self.raw)
        self.assertIn("pillow==11.1.0", self.raw)
        self.assertIn("psutil==6.1.1", self.raw)

    def test_no_drive_mounts_or_secrets(self) -> None:
        for forbidden in ("drive.mount", "google.colab.userdata", "GEMINI_API_KEY", "OPENAI_API_KEY", "sk-"):
            self.assertNotIn(forbidden, self.raw)

    def test_all_code_cells_parse_and_schema_fields_present(self) -> None:
        code_cells = [c for c in self.data["cells"] if c["cell_type"] == "code"]
        self.assertGreaterEqual(len(code_cells), 4)
        for idx, cell in enumerate(code_cells):
            source = "".join(cell["source"])
            ast.parse(source, filename=f"cell_{idx}.py")
        for field in (
            "language", "model_id", "device", "repeats", "init_seconds",
            "cer_mean", "failures", "median_latency_s", "p95_latency_s",
            "throughput_pps", "peak_rss_mb",
        ):
            self.assertIn(f"'{field}'", self.raw)
        self.assertIn("paddle.device.is_compiled_with_cuda()", self.raw)
        self.assertIn("unavailable", self.raw)


if __name__ == "__main__":
    unittest.main()
