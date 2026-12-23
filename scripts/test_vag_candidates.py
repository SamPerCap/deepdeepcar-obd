"""Tests of scripts/vag_candidates.py: python scripts/test_vag_candidates.py"""
import unittest

import vag_candidates as v


def variant(formula, cars=1, unit=''):
    return {'cars': cars, 'formula': formula, 'equations': [formula], 'unit': unit, 'decode': v.parse_equation(formula)}


class Equations(unittest.TestCase):
    def value(self, eq, raw):
        return round(v.evaluate(v.parse_equation(eq), raw), 4)

    def test_lengths_and_signs(self):
        self.assertEqual(self.value('A*0.75-48', 100), 27)
        self.assertEqual(self.value('SIGNED(A)*281/100', 0xFF), -2.81)
        self.assertEqual(self.value('INT16(A:B)/2000', 0xFFFF), 32.7675)
        self.assertEqual(self.value('MAX(MIN(SIGNED16(INT16(A:B))/10:3276):-3276)', 0xFFFF), -0.1)
        self.assertEqual(self.value('MAX(MIN(SIGNED32(INT32(A:B:C:D))/10:214748364):-214748364)', 0xFFFFFFFF), -0.1)
        self.assertEqual(self.value('MIN(INT32(A:B:C:D)/1000:4294967)', 0xFFFFFFFF), 4294967.295)

    def test_inner_bytes_are_not_the_first_ones(self):
        self.assertIsNone(v.parse_equation('INT16(AQ:AR)/10'))
        self.assertIsNone(v.parse_equation('INT32(E:F:G:H)/10'))


class Pick(unittest.TestCase):
    def test_length_must_match(self):
        self.assertIsNone(v.pick([variant('INT16(A:B)/10', 9)], 1)[0])
        self.assertIsNone(v.pick([variant('A', 9)], 2)[0])
        self.assertEqual(v.pick([variant('INT16(A:B)/10', 9), variant('A*0.75-48', 1)], 1)[0]['formula'], 'A*0.75-48')

    def test_most_cars_unless_overridden(self):
        options = [variant('INT16(A:B)/10', 1, 'bar'), variant('INT16(A:B)/100', 5, '%')]
        self.assertEqual(v.pick(options, 2)[0]['unit'], '%')
        self.assertEqual(v.pick(options, 2, {'formula': 'INT16(A:B)/10', 'because': 'x'}), (options[0], 'x'))

    def test_several_values_in_one_answer(self):
        self.assertIsNone(v.pick([variant('INT32(A:B:C:D)/10', 5), variant('INT32(E:F:G:H)/10', 5)], None)[0])


class Judge(unittest.TestCase):
    def test_agreement(self):
        self.assertIsNone(v.judge([(0, 10.5, 10), (0, 20, 20), (0, 30, 30)], 1))

    def test_no_agreement(self):
        self.assertIn('only 2', v.judge([(0, 10, 10), (0, 90, 90)], 1))
        self.assertIn('out of tolerance', v.judge([(0, 10, 10), (0, 20, 20), (0, 33, 30)], 1))
        self.assertIn('barely moved', v.judge([(0, 1, 1), (0, 1.01, 1), (0, 0.99, 1)], 0.02))


if __name__ == '__main__':
    unittest.main()
