from signalo.intelligence.data_quality import assess_data_quality
def validate_data(df):
    report=assess_data_quality(df); return {"passed":report.score>=.8,"score":report.score,"checks":report.checks,"warnings":report.warnings}
