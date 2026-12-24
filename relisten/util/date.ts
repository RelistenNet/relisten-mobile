import dayjs from 'dayjs';

export const getShowDate = (date: string | Date) => {
  const internal = dayjs(date);

  return internal.format('YYYY-MM-DD');
};
