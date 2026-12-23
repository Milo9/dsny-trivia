"""validate_batch.py must never offer or accept the ID of a retired question."""
import contextlib
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
import validate_batch


def question(qid):
    return {'id': qid, 'question': 'Which lamp-dwelling character grants wishes?',
            'answers': ['Genie', 'Iago', 'Abu', 'Jafar'], 'difficulty': 'easy', 'category': 'characters'}


class ValidateBatchIds(unittest.TestCase):
    def run_batch(self, qid):
        active = [{**question(5), 'question': 'An existing question?'}]
        with tempfile.TemporaryDirectory() as folder:
            draft = Path(folder) / 'draft.json'
            draft.write_text(json.dumps([question(qid)]), encoding='utf-8')
            out = io.StringIO()
            with mock.patch.object(validate_batch, 'load_corpus', return_value=active), \
                    mock.patch.object(validate_batch, 'load_retired_ids', return_value={9}), \
                    mock.patch.object(sys, 'argv', ['validate_batch.py', str(draft)]), \
                    contextlib.redirect_stdout(out):
                return validate_batch.main(), out.getvalue()

    def test_retired_id_is_rejected(self):
        code, out = self.run_batch(9)
        self.assertEqual(code, 1)
        self.assertIn('id 9 already used by a retired question', out)

    def test_next_id_counts_retired_questions(self):
        code, out = self.run_batch(10)
        self.assertEqual(code, 0, out)
        self.assertIn('counted): 10', out)


if __name__ == '__main__':
    unittest.main()
